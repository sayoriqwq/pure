import { afterEach, expect, it, vi } from "vitest";
import { deploy } from "./deploy.mjs";

const input = {
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "worker-api",
  PUBLIC_WORKER_URL: "https://pure-publisher.example.workers.dev",
  IMAGE_ORIGIN: "https://pure-images.example.workers.dev",
  IMAGE_ALIASES: "https://old.invalid",
  R2_BUCKET: "pure",
};

function controls() {
  const services = new Map([
    ["workers/subdomain", { subdomain: "example" }],
    ["r2/buckets/pure/domains/managed", { enabled: false }],
    ["r2/buckets/pure/domains/custom", { domains: [] }],
    ["r2/buckets/pure/objects?per_page=1", []],
  ]);
  const prefix =
    "https://api.cloudflare.com/client/v4/accounts/" + input.CLOUDFLARE_ACCOUNT_ID + "/";
  vi.stubGlobal("fetch", (url, init) => {
    expect(url.startsWith(prefix)).toBe(true);
    expect(init.redirect).toBe("error");
    expect(init.method ?? "GET").toBe("GET");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer worker-api");
    const path = url.slice(prefix.length);
    if (!services.has(path))
      return Response.json({ success: false, errors: [{ code: 10007 }] }, { status: 404 });
    return Response.json({ success: true, result: services.get(path) });
  });
  const run = vi.fn();
  return { services, run };
}

function installed(role, bucket = "pure") {
  return {
    bindings: [
      { name: "PURE_ROLE", type: "plain_text", text: role },
      { name: "BUCKET", type: "r2_bucket", bucket_name: bucket },
    ],
  };
}

afterEach(() => vi.unstubAllGlobals());

it("deploys independent entries with the same private bucket and no copied secret", async () => {
  const { services, run } = controls();
  await expect(deploy(input, ["publisher"], run)).rejects.toThrow(/images/);
  await deploy(input, ["images", "--check"], run);
  expect(run).not.toHaveBeenCalled();
  await deploy({ ...input, PUBLISH_TOKEN: "never-pass" }, ["images"], run);
  const [image, env] = run.mock.calls[0];
  expect(image.name).toBe("pure-images");
  expect(image.entrypoint).toMatch(/\/images\.ts$/);
  expect(image.vars).toEqual({
    PURE_ROLE: "images",
    PURE_TARGET: "5d07dbe99b1906935e8e28a5107d9af1428c231092e8a76e5ce1dc95f9b47e30",
  });
  expect(image.bucket).toBe("pure");
  expect(env).toEqual({
    CLOUDFLARE_ACCOUNT_ID: input.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: input.CLOUDFLARE_API_TOKEN,
  });

  services.set("workers/scripts/pure-images/settings", installed("images"));
  await deploy(input, ["publisher"], run);
  const [publisher] = run.mock.calls[1];
  expect(publisher.name).toBe("pure-publisher");
  expect(publisher.entrypoint).toMatch(/\/index\.ts$/);
  expect(publisher.bucket).toEqual(image.bucket);
  expect(publisher.vars).toMatchObject({
    PURE_TARGET: image.vars.PURE_TARGET,
    IMAGE_ORIGIN: input.IMAGE_ORIGIN,
    IMAGE_ALIASES: input.IMAGE_ALIASES,
  });
  const prior = installed("publisher");
  prior.bindings.push({ type: "plain_text", name: "IMAGE_ORIGIN", text: input.IMAGE_ORIGIN });
  prior.bindings.push({ type: "secret_text", name: "PUBLISH_TOKEN" });
  services.set("workers/scripts/pure-publisher/settings", prior);
  await deploy(input, ["publisher"], run);
  expect(run.mock.calls[2][0]).toEqual(publisher);
});

it.each([
  ["workers/subdomain", { subdomain: "other" }],
  ["r2/buckets/pure/objects?per_page=1", [{ key: "unexpected.md" }]],
  ["r2/buckets/pure/domains/managed", { enabled: true }],
  ["r2/buckets/pure/domains/custom", { domains: [{ enabled: true }] }],
  ["workers/scripts/pure-images/settings", installed("publisher")],
  ["workers/scripts/pure-publisher/settings", installed("publisher", "wrong-bucket")],
  [
    "workers/scripts/pure-images/settings",
    { bindings: [...installed("images").bindings, { name: "PUBLISH_TOKEN", type: "secret_text" }] },
  ],
])("blocks unsafe service settings %s %o", async (path, value) => {
  const { services, run } = controls();
  services.set(path, value);
  await expect(deploy(input, ["images"], run)).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
});

it("does not infer an upload or query real credentials for a dry run", async () => {
  const run = vi.fn();
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  await expect(deploy(input, [], run)).rejects.toThrow(/Usage/);
  await expect(deploy(input, ["publisher", "--invalid"], run)).rejects.toThrow(/Usage/);
  await expect(deploy({ ...input, R2_BUCKET: "pure-local" }, ["images"], run)).rejects.toThrow();
  await expect(deploy(input, ["publisher", "--dry-run"], run)).resolves.toMatch(/^Packed /);
  expect(read).not.toHaveBeenCalled();
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0][1]).toBeUndefined();
});

it("propagates a failed cf upload", async () => {
  const { run } = controls();
  run.mockRejectedValueOnce(new Error("Upload failed"));
  await expect(deploy(input, ["images"], run)).rejects.toThrow("Upload failed");
});

it("requires all old image hosts during a switch and a rollback, without contacting them", async () => {
  const { services, run } = controls();
  services.set("workers/scripts/pure-images/settings", installed("images"));
  services.set("r2/buckets/pure/objects?per_page=1", [{ key: "existing.webp" }]);
  const a = "https://past-images.example.workers.dev";
  const b = input.IMAGE_ORIGIN;
  const previous = installed("publisher");
  const primary = { name: "IMAGE_ORIGIN", type: "plain_text", text: a };
  const aliases = { name: "IMAGE_ALIASES", type: "plain_text", text: input.IMAGE_ALIASES };
  previous.bindings.push(primary, aliases);
  services.set("workers/scripts/pure-publisher/settings", previous);
  await expect(deploy(input, ["publisher"], run)).rejects.toThrow(/IMAGE_ALIASES/);
  await expect(deploy({ ...input, IMAGE_ALIASES: a }, ["publisher"], run)).rejects.toThrow(
    /IMAGE_ALIASES/,
  );
  expect(run).not.toHaveBeenCalled();
  await deploy({ ...input, IMAGE_ALIASES: a + "," + aliases.text }, ["publisher"], run);
  primary.text = b;
  aliases.text = a + "," + input.IMAGE_ALIASES;
  services.set("workers/scripts/past-images/settings", installed("images"));
  await expect(deploy({ ...input, IMAGE_ORIGIN: a }, ["publisher"], run)).rejects.toThrow(
    /IMAGE_ALIASES/,
  );
  await deploy(
    { ...input, IMAGE_ORIGIN: a, IMAGE_ALIASES: b + "," + input.IMAGE_ALIASES },
    ["publisher"],
    run,
  );
  expect(run).toHaveBeenCalledTimes(2);
});

it("requires a verified publisher handoff for a nonempty bucket, even after deploying new images", async () => {
  const { services, run } = controls();
  const a = input.IMAGE_ORIGIN;
  const b = "https://new-images.example.workers.dev";
  const old = installed("publisher");
  const aliases = { name: "IMAGE_ALIASES", type: "plain_text", text: input.IMAGE_ALIASES };
  old.bindings.push({ name: "IMAGE_ORIGIN", type: "plain_text", text: a }, aliases);
  services.set("r2/buckets/pure/objects?per_page=1", [{ key: "existing.md" }]);
  services.set("workers/scripts/pure-publisher/settings", old);
  services.set("workers/scripts/pure-images/settings", installed("images"));
  await deploy({ ...input, IMAGE_ORIGIN: b }, ["images"], run);
  services.set("workers/scripts/new-images/settings", installed("images"));
  const next = {
    ...input,
    PUBLIC_WORKER_URL: "https://new-publisher.example.workers.dev",
    IMAGE_ORIGIN: b,
    IMAGE_ALIASES: [a, input.IMAGE_ALIASES].join(","),
  };
  await expect(deploy(next, ["publisher"], run)).rejects.toThrow(/PREVIOUS_WORKER_URL/);
  const handoff = { ...next, PREVIOUS_WORKER_URL: input.PUBLIC_WORKER_URL };
  await expect(deploy(handoff, ["publisher"], run)).rejects.toThrow(/IMAGE_ALIASES/);
  aliases.text += "," + b;
  await expect(deploy({ ...handoff, IMAGE_ALIASES: a }, ["publisher"], run)).rejects.toThrow(
    /IMAGE_ALIASES/,
  );
  expect(run).toHaveBeenCalledTimes(1);
  await deploy(handoff, ["publisher"], run);
  expect(run.mock.calls[1][0].vars).not.toHaveProperty("PREVIOUS_WORKER_URL");
  expect(run.mock.calls[1][1]).not.toHaveProperty("PREVIOUS_WORKER_URL");

  const current = installed("publisher");
  const additional = "https://later-images.example.workers.dev";
  current.bindings.push(
    { name: "IMAGE_ORIGIN", type: "plain_text", text: b },
    { name: "IMAGE_ALIASES", type: "plain_text", text: next.IMAGE_ALIASES + "," + additional },
  );
  services.set("workers/scripts/new-publisher/settings", current);
  const rollback = {
    ...input,
    PREVIOUS_WORKER_URL: next.PUBLIC_WORKER_URL,
    IMAGE_ALIASES: aliases.text,
  };
  await expect(deploy(rollback, ["publisher"], run)).rejects.toThrow(/IMAGE_ALIASES/);
  expect(run).toHaveBeenCalledTimes(2);
  await deploy({ ...rollback, IMAGE_ALIASES: aliases.text + "," + additional }, ["publisher"], run);
  expect(run.mock.calls[2][0].name).toBe("pure-publisher");
  expect(run.mock.calls[2][0].vars.PURE_TARGET).toEqual(run.mock.calls[1][0].vars.PURE_TARGET);
});

it.each([
  ["unknown-publisher.example", undefined],
  ["other-publisher.other", installed("publisher")],
  ["pure-publisher.example", installed("publisher")],
  ["other-publisher.example", installed("images")],
  ["other-publisher.example", installed("publisher", "other-bucket")],
])("blocks an unverified previous publisher %s", async (host, prior) => {
  const { services, run } = controls();
  services.set("workers/scripts/pure-images/settings", installed("images"));
  services.set("r2/buckets/pure/objects?per_page=1", [{ key: "present.md" }]);
  if (prior) {
    prior.bindings.push({ name: "IMAGE_ORIGIN", type: "plain_text", text: input.IMAGE_ORIGIN });
    services.set(`workers/scripts/${host.split(".")[0]}/settings`, prior);
  }
  await expect(
    deploy(
      { ...input, PREVIOUS_WORKER_URL: "https://" + host + ".workers.dev" },
      ["publisher"],
      run,
    ),
  ).rejects.toThrow();
  expect(run).not.toHaveBeenCalled();
});
