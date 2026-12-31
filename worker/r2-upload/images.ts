import { isImage } from "./media";

export default {
  async fetch(request, { BUCKET, PURE_TARGET }) {
    const missing = () =>
      new Response(null, {
        status: 404,
        headers: { "X-Pure-Worker": "images", "X-Pure-Target": PURE_TARGET ?? "" },
      });
    const key = new URL(request.url).pathname.slice(1);
    if ((request.method !== "GET" && request.method !== "HEAD") || !isImage(key)) return missing();
    const file = request.method === "GET" ? await BUCKET.get(key) : null;
    const image = request.method === "HEAD" ? await BUCKET.head(key) : file;
    if (!image || image.httpMetadata?.contentType !== "image/webp") return missing();
    return new Response(file?.body ?? null, {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(image.size),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        ETag: image.httpEtag,
      },
    });
  },
} satisfies ExportedHandler<{ BUCKET: R2Bucket; PURE_TARGET?: string }>;
