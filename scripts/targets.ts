import { hash } from "node:crypto";
import { z } from "astro/zod";
import { imageSources } from "../worker/r2-upload/media.ts";

const label = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
const worker = /^https:\/\/([a-z][a-z0-9-]*)\.([a-z0-9-]+)\.workers\.dev$/;
const accountId = z.string().regex(/^[a-f0-9]{32}$/);
export const endpoints = z.object({
  CLOUDFLARE_ACCOUNT_ID: accountId,
  R2_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
    .refine((name) => name !== "pure-local"),
  PUBLIC_WORKER_URL: z.string(),
  IMAGE_ORIGIN: z.string(),
  IMAGE_ALIASES: z.string().optional(),
});

export function targetFingerprint(
  env: Pick<z.infer<typeof endpoints>, "CLOUDFLARE_ACCOUNT_ID" | "R2_BUCKET">,
  subdomain: string,
) {
  return hash("sha256", JSON.stringify([env.CLOUDFLARE_ACCOUNT_ID, env.R2_BUCKET, subdomain]));
}

export function workerTargets(input: z.infer<typeof endpoints>) {
  const { PUBLIC_WORKER_URL, IMAGE_ORIGIN, IMAGE_ALIASES } = input;
  const publisher = worker.exec(PUBLIC_WORKER_URL);
  const images = worker.exec(IMAGE_ORIGIN);
  if (!publisher || !label.safeParse(publisher[1]).success || !publisher[1]!.endsWith("-publisher"))
    throw new Error("PUBLIC_WORKER_URL must be https://<name>-publisher.<account>.workers.dev");
  if (!images || !label.safeParse(images[1]).success || !images[1]!.endsWith("-images"))
    throw new Error("IMAGE_ORIGIN must be https://<name>-images.<account>.workers.dev");
  if (!label.safeParse(publisher[2]).success || publisher[2] !== images[2])
    throw new Error("Both workers must use the same workers.dev account subdomain");
  const media = imageSources(IMAGE_ORIGIN, IMAGE_ALIASES);
  if (!media || media.aliases.includes(PUBLIC_WORKER_URL))
    throw new Error("Check IMAGE_ALIASES against the two current Worker addresses");
  return {
    subdomain: publisher[2]!,
    fingerprint: targetFingerprint(input, publisher[2]!),
    images: images[1]!,
    publisher: publisher[1]!,
    origin: media.origin,
    aliases: media.aliases,
  };
}

export const cloudflareCredentials = z.object({
  CLOUDFLARE_ACCOUNT_ID: accountId,
  CLOUDFLARE_API_TOKEN: z.string().min(1),
});

export async function readApi(url: string, token: string) {
  return fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
}

export class CloudflareReadError extends Error {
  readonly status: number;
  constructor(path: string, status: number) {
    super(`Could not check ${path} (HTTP ${status})`);
    this.status = status;
  }
}

export async function cloudflare(
  env: z.infer<typeof cloudflareCredentials>,
  path: string,
  allowMissingWorker = false,
): Promise<unknown> {
  const response = await readApi(
    `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/${path}`,
    env.CLOUDFLARE_API_TOKEN,
  );
  if (allowMissingWorker && response.status === 404) {
    const failure = z
      .object({ errors: z.array(z.object({ code: z.number() })) })
      .parse(await response.json());
    const code = failure.errors[0]?.code;
    if (code === 10007 || code === 10090) return undefined;
  }
  if (!response.ok) throw new CloudflareReadError(path, response.status);
  return z.object({ success: z.literal(true), result: z.unknown() }).parse(await response.json())
    .result;
}
