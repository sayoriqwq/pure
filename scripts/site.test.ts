import { afterEach, expect, it, vi } from "vitest";
import { initialize, publish } from "./site.ts";
import type { deployWorker } from "./cf-deploy.ts";

const production = {
  GITHUB_ACTIONS: "true",
  GITHUB_REPOSITORY_OWNER: "author",
  GITHUB_REPOSITORY: "author/pure",
  PURE_SITE: "author/pure",
  GITHUB_REF: "refs/heads/main",
  IMAGE_ORIGIN: "https://pure-images.example.workers.dev",
  PUBLIC_WORKER_URL: "https://pure-publisher.example.workers.dev",
  SITE_SHA: "a".repeat(40),
  CONTENT_SHA: "b".repeat(40),
  GITHUB_TOKEN: "site",
  CONTENT_READ_TOKEN: "content",
  CLOUDFLARE_ACCOUNT_ID: "1".repeat(32),
  CLOUDFLARE_API_TOKEN: "workers",
  R2_BUCKET: "publishing-images",
};

const target = "6dc3ad3288fcae0c72fb9f3f63f754864c37f6496dbd26a7a4575eaf5e92b218";
const site = "https://pure.example.workers.dev";

function services(env = production) {
  vi.useFakeTimers();
  const api = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/workers/`;
  const workers = {
    imageRole: "images",
    feedRole: "publisher",
    feedTarget: env.IMAGE_ORIGIN,
    imageTarget: target,
    publisherTarget: target,
    aliases: "4f53cda18c2b",
  };
  const heads: Record<string, string> = {
    pure: production.SITE_SHA,
    "pure-content": production.CONTENT_SHA,
  };
  const state = {
    installed: true,
    subdomain: "example",
    version: "old",
    release: "old",
    markerTarget: target,
    percentage: 100,
    bindings: [] as { name: string; type: string }[],
    afterUpload: [] as number[],
  };
  const upload = vi.fn<typeof deployWorker>(async (options) => {
    if (!("release" in options)) throw new Error("Wrong service");
    state.version = "new";
    state.release = options.release;
    state.installed = true;
    return state.version;
  });
  const deployment = vi.fn(() => ({
    id: "deployment-" + state.version,
    versions: [{ version_id: state.version, percentage: state.percentage }],
  }));
  const marker = vi.fn(() =>
    Response.json({ site: "pure", target: state.markerTarget, release: state.release }),
  );
  const result = (value: unknown) => Response.json({ success: true, result: value });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const token = new Headers(init.headers).get("Authorization");
    expect(init.redirect).toBe("error");
    if (url === env.IMAGE_ORIGIN + "/thoughts") {
      expect(token).toBeNull();
      return new Response(null, {
        status: 404,
        headers: { "x-pure-worker": workers.imageRole, "x-pure-target": workers.imageTarget },
      });
    }
    if (url === env.PUBLIC_WORKER_URL + "/thoughts") {
      expect(token).toBeNull();
      return Response.json(
        { items: [] },
        {
          headers: {
            "x-pure-worker": workers.feedRole,
            "x-pure-publisher-origin": env.PUBLIC_WORKER_URL,
            "x-pure-image-origin": workers.feedTarget,
            "x-pure-target": workers.publisherTarget,
            "x-pure-image-aliases": workers.aliases,
            "access-control-allow-origin": "*",
          },
        },
      );
    }
    if (url.startsWith(site + "/pure-release.json?check=")) {
      expect(token).toBeNull();
      return marker();
    }
    if (url.startsWith(api)) {
      expect(token).toBe("Bearer workers");
      if (url === api + "subdomain") return result({ subdomain: state.subdomain });
      if (url === api + "scripts/pure/settings")
        return state.installed
          ? result({ bindings: state.bindings })
          : Response.json({ errors: [{ code: 10007 }] }, { status: 404 });
      expect(url).toBe(api + "scripts/pure/deployments");
      if (state.version === "new" && state.afterUpload.length)
        return new Response(null, { status: state.afterUpload.shift() });
      return result({ deployments: [deployment(), { id: "older" }] });
    }
    const repo = new URL(url).pathname.split("/")[3]!;
    expect(url).toBe(`https://api.github.com/repos/author/${repo}/git/ref/heads/main`);
    expect(token).toBe(repo === "pure" ? "Bearer site" : "Bearer content");
    return Response.json({ object: { sha: heads[repo] } });
  });
  return { heads, upload, state, workers, deployment, marker };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("initializes only the empty site, never replaces an existing release and checks without writing", async () => {
  const { state, upload } = services();
  state.installed = false;
  await expect(initialize(production, "--check", upload)).resolves.toContain(site);
  expect(upload).not.toHaveBeenCalled();
  await expect(initialize(production, "--create", upload)).resolves.toContain("deployment-new");
  expect(upload.mock.calls[0][0]).toEqual({ name: "pure", target, release: state.release });
  await expect(initialize(production, "--create", upload)).resolves.toContain(
    "Already initialized",
  );
  expect(upload).toHaveBeenCalledTimes(1);
});

it("refuses to initialize another account or overwrite an unrelated Worker", async () => {
  const { state, upload, marker } = services();
  state.subdomain = "other";
  await expect(initialize(production, "--create", upload)).rejects.toThrow();
  state.subdomain = "example";
  marker.mockReturnValue(new Response(null, { status: 404 }));
  await expect(initialize(production, "--create", upload)).rejects.toThrow(/overwrite/);
  expect(upload).not.toHaveBeenCalled();
});

it.each([
  { name: "PUBLISH_TOKEN", type: "secret_text" },
  { name: "OTHER_SECRET", type: "secret_key" },
  { name: "BUCKET", type: "r2_bucket" },
])("rejects site binding %o before initialization or deployment", async (binding) => {
  const { state, upload } = services();
  state.bindings.push(binding);
  await expect(initialize(production, "--create", upload)).rejects.toThrow(/bindings/);
  await expect(publish(production, upload)).rejects.toThrow(/bindings/);
  expect(upload).not.toHaveBeenCalled();
});

it("never passes credentials to the dry run, even in an authenticated shell", async () => {
  const { upload } = services();
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  await initialize(production, "--dry-run", upload);
  expect(upload).toHaveBeenCalledWith({ name: "pure", target, release: "local" });
  expect(request).not.toHaveBeenCalled();
  await expect(initialize(production, "--invalid", upload)).rejects.toThrow();
  expect(upload).toHaveBeenCalledTimes(1);
});

it.each(["pure", "pure-content"])("discards the build when %s has changed", async (repo) => {
  const { heads, upload } = services();
  heads[repo] = "c".repeat(40);
  await expect(publish(production, upload)).resolves.toBe("Discarded stale build");
  expect(upload).not.toHaveBeenCalled();
});

it("deploys only dist to pure, reports the live version and withholds private identifiers", async () => {
  const { upload, state } = services();
  const report = await publish(production, upload);
  expect(upload).toHaveBeenCalledWith(
    { name: "pure", release: state.release, target, directory: "dist" },
    {
      CLOUDFLARE_ACCOUNT_ID: production.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: production.CLOUDFLARE_API_TOKEN,
    },
  );
  expect(report).toContain("deployment-new · version new · " + site);
  expect(report).toMatch(/content [0-9a-f]{12}/);
  expect(report).not.toContain(production.CONTENT_SHA);
  expect(report).not.toContain(production.R2_BUCKET);
  expect(report).not.toContain(production.CLOUDFLARE_ACCOUNT_ID);
  expect(upload).toHaveBeenCalledTimes(1);
});

it("does not interrupt split traffic or race a manual rollback", async () => {
  const { state, deployment, upload } = services();
  state.percentage = 50;
  await expect(publish(production, upload)).rejects.toThrow(/100%/);
  state.percentage = 100;
  deployment.mockReturnValueOnce({
    id: "before",
    versions: [{ version_id: "before", percentage: 100 }],
  });
  await expect(publish(production, upload)).rejects.toThrow(/changed/);
  expect(upload).not.toHaveBeenCalled();
});

it("requires the prior public site marker to match this deployment target", async () => {
  const { state, upload } = services();
  state.markerTarget = "other";
  await expect(publish(production, upload)).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
});

it("waits for both the cf receipt version and the new public asset, without repeating the upload", async () => {
  const { upload, marker, deployment, state } = services();
  state.bindings.push({ name: "ASSETS", type: "assets" });
  state.afterUpload.push(503, 429);
  const old = deployment();
  deployment.mockReturnValueOnce(old).mockReturnValueOnce(old).mockReturnValueOnce(old);
  marker
    .mockReturnValueOnce(marker())
    .mockImplementationOnce(() => {
      throw new TypeError("DNS lookup failed");
    })
    .mockReturnValueOnce(new Response(null, { status: 404 }));
  const result = publish(production, upload);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  await vi.runAllTimersAsync();
  await expect(result).resolves.toContain("deployment-new");
  expect(upload).toHaveBeenCalledTimes(1);
});

it.each(["version", "marker"])("times out on stale %s without uploading again", async (which) => {
  const { upload, marker, deployment } = services();
  if (which === "version") deployment.mockReturnValue(deployment());
  else marker.mockImplementation(() => Response.json({ site: "pure", target, release: "old" }));
  const result = expect(publish(production, upload)).rejects.toThrow(/timed out/i);
  await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  await vi.runAllTimersAsync();
  await result;
  expect(upload).toHaveBeenCalledTimes(1);
});

it("stops on a denied deployment lookup without repeating the upload", async () => {
  const { state, upload } = services();
  state.afterUpload.push(403);
  await expect(publish(production, upload)).rejects.toThrow(/403/);
  expect(upload).toHaveBeenCalledTimes(1);
});

it("does not claim success after an ambiguous CLI failure", async () => {
  const { upload } = services();
  upload.mockResolvedValueOnce(null);
  await expect(publish(production, upload)).rejects.toThrow(/receipt/);
  expect(upload).toHaveBeenCalledTimes(1);
});

it.each([
  { GITHUB_ACTIONS: "false" },
  { PURE_SITE: "" },
  { R2_BUCKET: "" },
  { GITHUB_REPOSITORY: "author/pure-archive" },
  { GITHUB_REF: "refs/heads/dev" },
  { PUBLIC_WORKER_URL: production.IMAGE_ORIGIN },
  { IMAGE_ORIGIN: "https://unrelated-images.other.workers.dev" },
  { IMAGE_ALIASES: production.IMAGE_ORIGIN },
])("rejects untrusted build inputs %o before sending any request", async (value) => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const upload = vi.fn();
  await expect(publish({ ...production, ...value }, upload)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  expect(upload).not.toHaveBeenCalled();
});

it.each([
  { imageRole: "" },
  { feedRole: "images" },
  { aliases: "83ddea395dc3" },
  { feedTarget: "https://old-images.example.workers.dev" },
])("stops on a missing or mismatched Worker %o", async (value) => {
  const { workers, upload } = services();
  Object.assign(workers, value);
  await expect(publish(production, upload)).rejects.toThrow();
  expect(upload).not.toHaveBeenCalled();
});

it.each([
  { R2_BUCKET: "other-bucket" },
  { CLOUDFLARE_ACCOUNT_ID: "2".repeat(32) },
  {
    PUBLIC_WORKER_URL: "https://pure-publisher.other.workers.dev",
    IMAGE_ORIGIN: "https://pure-images.other.workers.dev",
  },
])("rejects even a matching pair of Workers outside the site target", async (changes) => {
  const env = { ...production, ...changes };
  const { upload } = services(env);
  await expect(publish(env, upload)).rejects.toThrow(/target/i);
  expect(upload).not.toHaveBeenCalled();
});

it.each(["imageTarget", "publisherTarget"] as const)(
  "requires a matching target on %s",
  async (key) => {
    const { upload, workers } = services();
    workers[key] = "";
    await expect(publish(production, upload)).rejects.toThrow(/target/i);
    expect(upload).not.toHaveBeenCalled();
  },
);

it("accepts renamed Workers that still serve the same account, bucket and subdomain", async () => {
  const env = {
    ...production,
    PUBLIC_WORKER_URL: "https://new-publisher.example.workers.dev",
    IMAGE_ORIGIN: "https://new-images.example.workers.dev",
  };
  const { upload } = services(env);
  await expect(publish(env, upload)).resolves.toContain("Published");
  expect(upload).toHaveBeenCalledTimes(1);
});
