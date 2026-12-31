import { hash, randomUUID } from "node:crypto";
import { z } from "astro/zod";
import { aliasFingerprint } from "../worker/r2-upload/media.ts";
import { deployWorker, markerFile, siteName } from "./cf-deploy.ts";
import {
  cloudflare,
  CloudflareReadError,
  cloudflareCredentials,
  endpoints,
  readApi,
  workerTargets,
} from "./targets.ts";

const script = "workers/scripts/" + siteName;
const identifier = z.string().regex(/^[\w-]+$/);
const revision = z.string().regex(/^[a-f0-9]{40}$/);
const account = endpoints.extend(cloudflareCredentials.shape);
const config = account.extend({
  GITHUB_ACTIONS: z.literal("true"),
  GITHUB_REPOSITORY_OWNER: identifier,
  GITHUB_REPOSITORY: z.string(),
  GITHUB_REF: z.literal("refs/heads/main"),
  PURE_SITE: z.string(),
  SITE_SHA: revision,
  CONTENT_SHA: revision,
  GITHUB_TOKEN: z.string().min(1),
  CONTENT_READ_TOKEN: z.string().min(1),
});
type Environment = z.infer<typeof account>;
type Targets = ReturnType<typeof workerTargets>;
type Upload = typeof deployWorker;

function siteOrigin(targets: Targets) {
  return `https://${siteName}.${targets.subdomain}.workers.dev`;
}

async function probe(url: string) {
  return fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000), cache: "no-store" });
}

async function checkWorkers(env: Environment, targets: Targets) {
  const [images, feed] = await Promise.all([
    probe(env.IMAGE_ORIGIN + "/thoughts"),
    probe(env.PUBLIC_WORKER_URL + "/thoughts"),
  ]);
  if (
    [images, feed].some((response) => response.headers.get("x-pure-target") !== targets.fingerprint)
  )
    throw new Error("Worker target mismatch. Check the account, bucket and workers.dev subdomain.");
  if (images.status !== 404 || images.headers.get("x-pure-worker") !== "images")
    throw new Error("IMAGE_ORIGIN must point to the read-only image Worker");
  if (
    feed.status !== 200 ||
    feed.headers.get("x-pure-worker") !== "publisher" ||
    feed.headers.get("x-pure-publisher-origin") !== env.PUBLIC_WORKER_URL ||
    feed.headers.get("access-control-allow-origin") !== "*" ||
    feed.headers.get("x-pure-image-origin") !== env.IMAGE_ORIGIN ||
    feed.headers.get("x-pure-image-aliases") !== (await aliasFingerprint(targets.aliases)) ||
    !Array.isArray((await feed.json())?.items)
  )
    throw new Error("Check the public feed, IMAGE_ORIGIN and IMAGE_ALIASES");
}

async function active(env: Environment) {
  const result = await cloudflare(env, script + "/deployments");
  const deployment = z.object({
    id: identifier,
    versions: z.tuple([z.object({ version_id: identifier, percentage: z.literal(100) })]),
  });
  const latest = z.object({ deployments: z.array(z.unknown()) }).parse(result).deployments[0];
  const parsed = deployment.safeParse(latest);
  if (!parsed.success) throw new Error("Expected one active version of pure at 100% traffic");
  return { id: parsed.data.id, version: parsed.data.versions[0].version_id };
}

async function readMarker(targets: Targets) {
  const response = await probe(
    siteOrigin(targets) + "/" + markerFile + "?check=" + randomUUID(),
  ).catch(() => undefined);
  if (!response?.ok) return;
  return z
    .object({
      site: z.literal(siteName),
      target: z.literal(targets.fingerprint),
      release: identifier,
    })
    .parse(await response.json()).release;
}

async function checkSite(env: Environment, targets: Targets, allowMissing = false) {
  const settings = await cloudflare(env, script + "/settings", allowMissing);
  if (allowMissing && settings === undefined) return false;
  const asset = z.object({
    type: z.literal("assets"),
    name: z
      .string()
      .refine((name) => name !== "PUBLISH_TOKEN")
      .optional(),
  });
  if (!z.object({ bindings: z.array(asset).optional() }).safeParse(settings).success)
    throw new Error("Unexpected bindings on pure. Remove secrets and R2 bindings from the site.");
  if (!(await readMarker(targets)))
    throw new Error("Site not initialized or target mismatch. Refusing to overwrite pure.");
  return true;
}

function retryable(error: unknown, creating: boolean) {
  if (error instanceof CloudflareReadError)
    return (
      error.status >= 500 ||
      error.status === 408 ||
      error.status === 429 ||
      (creating && error.status === 404)
    );
  return error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError");
}

async function rollOut(env: Environment, targets: Targets, upload: Upload, directory?: string) {
  const release = randomUUID();
  const version = await upload(
    { name: siteName, release, target: targets.fingerprint, directory },
    cloudflareCredentials.parse(env),
  );
  if (!version) throw new Error("Missing cf deployment receipt");
  const deadline = Date.now() + 5 * 60_000;
  do {
    const deployment = await active(env).catch((error) => {
      if (!retryable(error, !directory)) throw error;
      return undefined;
    });
    if (deployment?.version === version && (await readMarker(targets)) === release)
      return `deployment ${deployment.id} · version ${version} · ${siteOrigin(targets)}`;
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  } while (Date.now() < deadline);
  throw new Error("Timed out verifying the active Worker version and public site for " + version);
}

export async function initialize(
  input: NodeJS.ProcessEnv,
  mode: string,
  upload: Upload = deployWorker,
) {
  const targets = workerTargets(endpoints.parse(input));
  const origin = siteOrigin(targets);
  if (mode === "--dry-run") {
    await upload({ name: siteName, target: targets.fingerprint, release: "local" });
    return "Packed empty site " + origin;
  }
  if (mode !== "--check" && mode !== "--create")
    throw new Error("Use --dry-run, --check or --create");
  const env = account.parse(input);
  const owner = z.object({ subdomain: z.literal(targets.subdomain) });
  owner.parse(await cloudflare(env, "workers/subdomain"));
  await checkWorkers(env, targets);
  if (await checkSite(env, targets, true)) return "Already initialized " + origin;
  if (mode === "--check") return "Ready to create " + origin;
  return "Initialized " + (await rollOut(env, targets, upload));
}

export async function publish(input: NodeJS.ProcessEnv, upload: Upload = deployWorker) {
  const env = config.parse(input);
  if (
    env.GITHUB_REPOSITORY !== env.GITHUB_REPOSITORY_OWNER + "/pure" ||
    env.PURE_SITE !== env.GITHUB_REPOSITORY
  )
    throw new Error("Set PURE_SITE to the intended owner/pure repository");
  const targets = workerTargets(env);
  await checkWorkers(env, targets);
  const previous = await active(env);
  await checkSite(env, targets);
  async function head(repo: string, token: string) {
    const response = await readApi(
      `https://api.github.com/repos/${env.GITHUB_REPOSITORY_OWNER}/${repo}/git/ref/heads/main`,
      token,
    );
    if (!response.ok) throw new Error(`Cannot verify ${repo} main (HTTP ${response.status})`);
    return z.object({ object: z.object({ sha: revision }) }).parse(await response.json()).object
      .sha;
  }
  const [site, content] = await Promise.all([
    head("pure", env.GITHUB_TOKEN),
    head("pure-content", env.CONTENT_READ_TOKEN),
  ]);
  if (site !== env.SITE_SHA || content !== env.CONTENT_SHA) return "Discarded stale build";
  if ((await active(env)).id !== previous.id)
    throw new Error("Active site changed during preflight");
  const deployed = await rollOut(env, targets, upload, "dist");
  return `Published Worker ${deployed} · site ${site.slice(0, 12)} · content ${hash("sha256", content).slice(0, 12)}`;
}

if (import.meta.main) {
  const [command, mode, ...extra] = process.argv.slice(2);
  if (command === "init" && mode && !extra.length) console.log(await initialize(process.env, mode));
  else if (command === "--dry-run" && !mode)
    await deployWorker({ name: siteName, target: "local", release: "local", directory: "dist" });
  else if (command === "publish" && !mode) console.log(await publish(process.env));
  else throw new Error("Expected init --dry-run|--check|--create, --dry-run or publish");
}
