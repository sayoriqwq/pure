import { maxThoughtSize, parseThought } from "./content";
import { aliasFingerprint, thoughtDay, type ImageSources } from "./media";

const pageSize = 30;

type Ranked = { date: string; key: string };

function rank(item: Ranked) {
  return item.date + "/" + item.key;
}

function newestFirst(a: Ranked, b: Ranked) {
  if (a.key === b.key) return 0;
  return rank(a) < rank(b) ? 1 : -1;
}

async function readEntry(bucket: R2Bucket, key: string, sources: ImageSources, day: string) {
  const object = await bucket.get(key);
  if (!object || object.size > maxThoughtSize) return;
  const parsed = parseThought(await object.bytes(), day, sources, object.customMetadata);
  if (!parsed) return;
  return { key, version: object.version, date: parsed.date, html: parsed.render() };
}

export async function feed(bucket: R2Bucket, sources: ImageSources, url: URL, target?: string) {
  const before = url.searchParams.get("before");
  const key = url.searchParams.get("key");
  const headers = {
    "X-Pure-Worker": "publisher",
    "X-Pure-Target": target ?? "",
    "X-Pure-Publisher-Origin": url.origin,
    "X-Pure-Image-Origin": sources.origin,
    "X-Pure-Image-Aliases": await aliasFingerprint(sources.aliases),
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  };
  if (key !== null) {
    const day = thoughtDay(key);
    if (!day || before !== null || url.searchParams.getAll("key").length !== 1)
      return new Response(null, { status: 400, headers });
    const item = await readEntry(bucket, key, sources, day);
    return Response.json({ items: item ? [item] : [] }, { headers });
  }
  if (
    before !== null &&
    (!/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d\//.test(before) ||
      thoughtDay(before.slice(17)) !== before.slice(0, 10))
  ) {
    return new Response(null, { status: 400, headers });
  }
  const candidates = [];
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix: "thoughts/", cursor, include: ["customMetadata"] });
    for (const object of listed.objects) {
      const { key } = object;
      const day = thoughtDay(key);
      if (!day || object.size > maxThoughtSize || (before && day > before.slice(0, 10))) continue;
      const date = object.checksums.sha256 && object.customMetadata?.date;
      if (before && date && rank({ date, key }) >= before) continue;
      const latestPossibleDate = date ?? day + " 23:59";
      candidates.push({ day, key, date: latestPossibleDate });
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  candidates.sort(newestFirst);
  const items = [];
  let offset = 0;
  while (offset < candidates.length) {
    if (items.length >= pageSize && rank(candidates[offset]) < rank(items[pageSize - 1])) break;
    const batch = candidates.slice(offset, offset + pageSize);
    const loaded = await Promise.all(
      batch.map(({ key, day }) => readEntry(bucket, key, sources, day)),
    );
    for (const item of loaded) {
      if (item && (!before || rank(item) < before)) items.push(item);
    }
    items.sort(newestFirst);
    offset += batch.length;
  }
  const more = items.length > pageSize || offset < candidates.length;
  return Response.json(
    {
      items: items.slice(0, pageSize),
      next: more ? rank(items[pageSize - 1]) : undefined,
    },
    { headers },
  );
}
