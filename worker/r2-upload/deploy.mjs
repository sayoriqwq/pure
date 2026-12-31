import { join } from "node:path";
import { z } from "astro/zod";
import { deployWorker } from "../../scripts/cf-deploy.ts";
import { imageSources } from "./media.ts";
import {
  cloudflare,
  cloudflareCredentials,
  endpoints,
  workerTargets,
} from "../../scripts/targets.ts";

const target = endpoints.extend({
  PREVIOUS_WORKER_URL: z.string().optional(),
});

async function installed(credentials, bucket, name, role) {
  const settings = await cloudflare(credentials, `workers/scripts/${name}/settings`, true);
  if (settings === undefined) return;
  const bindings = z
    .array(
      z.object({
        name: z.string(),
        type: z.string(),
        bucket_name: z.string().optional(),
        text: z.string().optional(),
      }),
    )
    .parse(settings?.bindings);
  const variable = (key) => bindings.find((b) => b.name === key && b.type === "plain_text")?.text;
  const bound = bindings.some(
    (b) => b.name === "BUCKET" && b.type === "r2_bucket" && b.bucket_name === bucket,
  );
  const unexpectedSecret = bindings.some((b) =>
    role === "images"
      ? b.type === "secret_text" || b.name === "PUBLISH_TOKEN"
      : b.name === "PUBLISH_TOKEN" && b.type !== "secret_text",
  );
  if (variable("PURE_ROLE") !== role || !bound || unexpectedSecret)
    throw new Error(`Unexpected role, bucket or secret on ${name}`);
  if (role === "images") return true;
  const sources = imageSources(variable("IMAGE_ORIGIN"), variable("IMAGE_ALIASES"));
  if (!sources) throw new Error(`Invalid IMAGE_ORIGIN or IMAGE_ALIASES on ${name}`);
  return new Set([sources.origin, ...sources.aliases]);
}

async function checkAccount(credentials, bucket, names, role, previousName) {
  const account = await cloudflare(credentials, "workers/subdomain");
  if (account?.subdomain !== names.subdomain)
    throw new Error("Workers subdomain does not belong to the selected account");

  const domains = `r2/buckets/${bucket}/domains`;
  const managed = await cloudflare(credentials, domains + "/managed");
  const custom = await cloudflare(credentials, domains + "/custom");
  if (managed?.enabled !== false || !Array.isArray(custom?.domains) || custom.domains.length)
    throw new Error("Use a private bucket with r2.dev disabled and no custom domains");

  const images = await installed(credentials, bucket, names.images, "images");
  if (role === "publisher" && !images) throw new Error("Deploy images before publisher");
  const publisher = await installed(credentials, bucket, names.publisher, "publisher");
  const previous =
    previousName && (await installed(credentials, bucket, previousName, "publisher"));
  if (previousName && !previous) throw new Error("Cannot verify PREVIOUS_WORKER_URL");

  if (!publisher && !previous && (role === "publisher" || !images)) {
    const objects = await cloudflare(credentials, `r2/buckets/${bucket}/objects?per_page=1`);
    if (!Array.isArray(objects) || objects.length !== 0)
      throw new Error("Use an empty bucket or identify its publisher with PREVIOUS_WORKER_URL");
  }

  if (role !== "publisher") return;
  if (previous && !previous.has(names.origin))
    throw new Error("Add the new IMAGE_ORIGIN to the previous publisher's IMAGE_ALIASES first");
  const current = new Set([names.origin, ...names.aliases]);
  for (const source of [...(publisher ?? []), ...(previous ?? [])]) {
    if (!current.has(source))
      throw new Error(
        "Preserve existing image origins in IMAGE_ALIASES before switching or rolling back",
      );
  }
}

export async function deploy(input, args, run = deployWorker) {
  const [role, mode] = args;
  if (
    !["images", "publisher"].includes(role) ||
    args.length > 2 ||
    (args.length === 2 && !["--dry-run", "--check"].includes(mode))
  )
    throw new Error("Usage: pnpm worker:deploy images|publisher [--dry-run|--check]");

  const env = target.parse(input);
  const names = workerTargets(env);
  const previousName = env.PREVIOUS_WORKER_URL
    ? workerTargets({ ...env, PUBLIC_WORKER_URL: env.PREVIOUS_WORKER_URL }).publisher
    : undefined;
  if (previousName === names.publisher)
    throw new Error("PREVIOUS_WORKER_URL must be different from PUBLIC_WORKER_URL");
  const options = {
    name: names[role],
    entrypoint: join(import.meta.dirname, role === "images" ? "images.ts" : "index.ts"),
    bucket: env.R2_BUCKET,
    vars: {
      PURE_ROLE: role,
      PURE_TARGET: names.fingerprint,
      ...(role === "publisher"
        ? {
            IMAGE_ORIGIN: env.IMAGE_ORIGIN,
            IMAGE_ALIASES: names.aliases.join(","),
          }
        : {}),
    },
  };
  const credentials = mode === "--dry-run" ? undefined : cloudflareCredentials.parse(input);
  if (credentials) await checkAccount(credentials, env.R2_BUCKET, names, role, previousName);
  if (mode !== "--check") await run(options, credentials);
  return `${mode === "--dry-run" ? "Packed" : mode === "--check" ? "Checked" : "Deployed"} ${options.name}.${names.subdomain}.workers.dev → ${env.R2_BUCKET}`;
}

if (import.meta.main) console.log(await deploy(process.env, process.argv.slice(2)));
