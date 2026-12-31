export function imageOrigin(value: string | undefined) {
  const url = value && URL.parse(value);
  if (url && url.protocol === "https:" && url.origin === value) return url;
}

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const postImage = /^posts\/\d{4}\/(?:0[1-9]|1[0-2])\/([a-z0-9-]{1,80})\/[a-f0-9]{12}\.webp$/;
const thoughtImage =
  /^images\/thoughts\/(\d{4}\/\d{2}\/\d{2})\/(?:[01]\d|2[0-3])[0-5]\d-[a-f0-9]{12}\.webp$/;
const thought = /^thoughts\/(\d{4}\/\d{2}\/\d{2})\/([a-z0-9-]{1,80})\.md$/;

function validDay(path: string) {
  const day = path.replaceAll("/", "-");
  const date = new Date(day + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day);
}

function isPostImage(key: string) {
  const post = postImage.exec(key);
  if (post) return slug.test(post[1]) && !["about", "thoughts", "index"].includes(post[1]);
  return false;
}

export function isImage(key: string) {
  if (isPostImage(key)) return true;
  const photo = thoughtImage.exec(key);
  return photo !== null && validDay(photo[1]);
}

export function thoughtDay(key: string) {
  const match = thought.exec(key);
  if (match && slug.test(match[2]) && validDay(match[1])) return match[1].replaceAll("/", "-");
}

export type ImageSources = { origin: string; aliases: string[] };

export function imageSources(
  origin: string | undefined,
  previous?: string,
): ImageSources | undefined {
  if (!origin || !imageOrigin(origin)) return;
  const aliases = previous ? previous.split(",").map((value) => value.trim()) : [];
  if (
    aliases.some((value) => !imageOrigin(value)) ||
    new Set([origin, ...aliases]).size !== aliases.length + 1
  )
    return;
  return { origin, aliases };
}

export function ownImageKey(src: string, sources: ImageSources) {
  const origin = URL.parse(src)?.origin;
  if (!origin || (origin !== sources.origin && !sources.aliases.includes(origin))) return;
  if (!src.startsWith(origin + "/")) return;
  const key = src.slice(origin.length + 1);
  if (isImage(key)) return key;
}

export async function aliasFingerprint(aliases: string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify([...aliases].sort()));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest, 0, 6), (n) => n.toString(16).padStart(2, "0")).join("");
}
