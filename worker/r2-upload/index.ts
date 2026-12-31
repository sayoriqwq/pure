import { maxImageSize, maxThoughtSize, parseThought, webpDimensions } from "./content";
import { imageSources, isImage, thoughtDay, type ImageSources } from "./media";
import { feed } from "./feed";

interface Env {
  BUCKET: R2Bucket;
  IMAGE_ORIGIN: string;
  IMAGE_ALIASES?: string;
  PUBLISH_TOKEN?: string;
  PURE_TARGET?: string;
}

const maxMetadataSize = 8192;
const operationId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const encoder = new TextEncoder();

function authorized(request: Request, token?: string) {
  if (!token) return false;
  const actual = encoder.encode(request.headers.get("authorization") ?? "");
  const expected = encoder.encode("Bearer " + token);
  return actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected);
}

async function readBody(request: Request, limit: number) {
  const length = request.headers.get("content-length");
  if (length && Number(length) > limit) return;
  if (!request.body) return new Uint8Array();
  const buffer = new Uint8Array(length ? Number(length) : limit);
  let size = 0;
  for await (const bytes of request.body) {
    if (size + bytes.length > buffer.length) return;
    buffer.set(bytes, size);
    size += bytes.length;
  }
  return buffer.subarray(0, size);
}

async function publish(
  request: Request,
  bucket: R2Bucket,
  sources: ImageSources,
  key: string,
  day?: string,
) {
  const type = day ? "text/markdown" : "image/webp";
  const mime = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mime !== type) return new Response(null, { status: 415 });
  const bytes = await readBody(request, day ? maxThoughtSize : maxImageSize);
  if (!bytes) return new Response(null, { status: 413 });

  const metadata: Record<string, string> = {};
  if (day) {
    const id = request.headers.get("idempotency-key");
    if (!id || !operationId.test(id)) return new Response(null, { status: 400 });
    const thought = parseThought(bytes, day, sources);
    const expected = request.headers.get("x-pure-attachments");
    if (!thought || (expected !== null && expected !== String(thought.attachments)))
      return new Response(null, { status: 422 });
    metadata.operation = id;
    metadata.date = thought.date;
    for (const [image, name] of thought.images) {
      const object = await bucket.head(image);
      if (!object?.customMetadata?.dimensions) return new Response(null, { status: 422 });
      metadata[name] = object.customMetadata.dimensions;
    }
    if (encoder.encode(JSON.stringify(metadata)).byteLength > maxMetadataSize) {
      return new Response(null, { status: 413 });
    }
  } else {
    const dimensions = webpDimensions(bytes);
    if (!dimensions) return new Response(null, { status: 422 });
    metadata.dimensions = dimensions;
  }

  const sha256 = await crypto.subtle.digest("SHA-256", bytes);
  const created = await bucket.put(key, bytes, {
    onlyIf: new Headers({ "If-None-Match": "*" }),
    httpMetadata: { contentType: type },
    customMetadata: metadata,
    sha256,
  });

  const stored = created ?? (await bucket.head(key));
  if (!stored) return new Response(null, { status: 503 });
  if (!created) {
    if (day) {
      const owner = stored.customMetadata?.operation;
      if (!owner) return new Response(null, { status: 412 });
      if (owner !== metadata.operation) return new Response(null, { status: 409 });
    }
    if (
      !stored.checksums.sha256 ||
      !crypto.subtle.timingSafeEqual(sha256, stored.checksums.sha256)
    ) {
      return new Response(null, { status: day ? 412 : 409 });
    }
  }

  return Response.json(
    day ? { key, version: stored.version } : { url: sources.origin + "/" + key },
    {
      status: created ? 201 : 200,
    },
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = url.pathname.slice(1);
    const sources = imageSources(env.IMAGE_ORIGIN, env.IMAGE_ALIASES);
    if (!sources || sources.origin === url.origin || sources.aliases.includes(url.origin))
      return new Response(null, { status: 503 });
    if (request.method === "GET" && key === "thoughts") {
      return feed(env.BUCKET, sources, url, env.PURE_TARGET);
    }
    if (request.method !== "PUT") return new Response(null, { status: 404 });
    if (!authorized(request, env.PUBLISH_TOKEN)) return new Response(null, { status: 401 });
    const day = thoughtDay(key);
    if (!day && !isImage(key)) return new Response(null, { status: 400 });
    return publish(request, env.BUCKET, sources, key, day);
  },
} satisfies ExportedHandler<Env>;
