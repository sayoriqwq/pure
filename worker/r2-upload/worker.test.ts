import { join } from "node:path";
import { Readable } from "node:stream";
import { Miniflare } from "miniflare";
import { afterEach, beforeEach, expect, test } from "vitest";
import { bundleWorker } from "../../scripts/cf-deploy.ts";

interface Feed {
  items: { key: string; date: string; html: string; version: string }[];
  next?: string;
}

const origin = "https://api.example.test/";
const images = "https://img.example.test";
const token = crypto.randomUUID();
const imageKey = "images/thoughts/2026/12/31/1823-e6c32f20008d.webp";
const key = "thoughts/2026/12/31/1823.md";
const webp = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAEAdQlZIVpPKBiOh/AAA=", "base64");
const note = "---\ndate: 2026-12-31 18:23\n---\n\n";
const nextImages = "https://new.example.test";
async function bundle(entry: string) {
  const contents = await bundleWorker(join(import.meta.dirname, entry + ".ts"));
  return {
    mainModule: "index.mjs",
    modulesRoot: process.cwd(),
    modules: { "index.mjs": { type: "esm" as const, contents } },
  };
}
const publisher = await bundle("index");
const reader = await bundle("images");
const PURE_TARGET = { type: "text" as const, value: "a".repeat(64) };
const BUCKET = { type: "r2" as const, name: "test" };

let app: Miniflare;
beforeEach(() => {
  app = new Miniflare({
    cf: false,
    workers: [
      ...[images, nextImages].map((value, i) => ({
        config: {
          name: i ? "moved" : "pure-publisher",
          compatibilityDate: "2026-01-01",
          manifest: publisher,
          env: {
            BUCKET,
            PURE_TARGET,
            PUBLISH_TOKEN: { type: "text" as const, value: token },
            IMAGE_ORIGIN: { type: "text" as const, value },
            IMAGE_ALIASES: { type: "text" as const, value: i ? images : nextImages },
          },
        },
      })),
      {
        config: {
          name: "images",
          compatibilityDate: "2026-01-01",
          manifest: reader,
          env: { BUCKET, PURE_TARGET },
        },
      },
    ],
  });
});
afterEach(async () => app.dispose());

function put(path: string, body: string | Buffer | Readable, headers: Record<string, string> = {}) {
  return app.dispatchFetch(origin + path, {
    method: "PUT",
    duplex: "half",
    headers: {
      authorization: "Bearer " + token,
      "content-type": typeof body === "string" ? "text/markdown; charset=utf-8" : "image/webp",
      "idempotency-key": crypto.randomUUID(),
      ...headers,
    },
    body,
  });
}

test("rejects unauthorized, invalid or incomplete uploads before any R2 write", async () => {
  expect((await put(imageKey, webp, { authorization: "Bearer fake" })).status).toBe(401);
  expect((await put(key, note + "text", { authorization: "" })).status).toBe(401);
  expect((await put("images/other.webp", webp)).status).toBe(400);
  expect((await put("posts/2026/12/about/000000000000.webp", webp)).status).toBe(400);
  expect((await put(imageKey.replace("12/31", "02/30"), webp)).status).toBe(400);
  expect((await put(imageKey, webp, { "content-type": "image/png" })).status).toBe(415);
  expect((await put(imageKey, Buffer.from("RIFF0000WEBP" + "x".repeat(32)))).status).toBe(422);
  const oversizedStream = Readable.from([Buffer.alloc(5 * 1024 * 1024), Buffer.alloc(1)]);
  expect((await put(imageKey, oversizedStream)).status).toBe(413);
  expect((await put(key, note + "字".repeat(22000))).status).toBe(413);
  expect((await put(key, note + "text", { "idempotency-key": "" })).status).toBe(400);
  expect((await put(key, note.replace("12-31", "12-30") + "text")).status).toBe(422);
  expect((await put(key, note + "![](https://example.test/x.webp)")).status).toBe(422);
  expect((await put(key, note + "![](" + images + "/" + imageKey + ")")).status).toBe(422);
  const bucket = await app.getR2Bucket("BUCKET");
  expect((await bucket.list()).objects).toHaveLength(0);
});

test("accepts post images without adding a thought", async () => {
  const postKey = "posts/2026/12/first-post/123456789abc.webp";
  const upload = await put(postKey, webp);
  expect(upload.status).toBe(201);
  expect(await upload.json()).toEqual({ url: images + "/" + postKey });
  const feed = await app.dispatchFetch(origin + "thoughts");
  expect(await feed.json()).toEqual({ items: [] });
});

test("publishes immutable WebP and one Markdown object, serving only rendered public content", async () => {
  const url = images + "/" + imageKey;
  const upload = await put(imageKey, webp);
  expect(upload.status).toBe(201);
  expect(await upload.json()).toEqual({ url });
  expect((await put(imageKey, webp)).status).toBe(200);
  const other = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvBEAAEAdQlZIVpPKBiOh/AAA=", "base64");
  expect((await put(imageKey, other)).status).toBe(409);
  const reader = await app.getWorker("images");
  const probe = await reader.fetch(images + "/thoughts");
  expect(probe.headers.get("x-pure-worker")).toBe("images");
  expect(probe.headers.get("x-pure-target")).toBe(PURE_TARGET.value);
  const photo = await reader.fetch(url);
  expect(photo.headers.get("Content-Type")).toBe("image/webp");
  expect(Buffer.from(await photo.arrayBuffer())).toEqual(webp);

  const source =
    note + "**好** <script>unsafe()</script> [link](javascript:alert(1))\n\n![](" + url + ")";
  const attachments = { "x-pure-attachments": "1" };
  expect((await put(key, note + "~~~\ntext\n\n![](" + url + ")", attachments)).status).toBe(422);
  const first = await put(key, source, attachments);
  expect(first.status).toBe(201);
  const receipt = (await first.json()) as { key: string; version: string };
  expect(receipt).toEqual({ key, version: expect.any(String) });
  const bucket = await app.getR2Bucket("BUCKET");
  expect(await (await bucket.get(key))?.text()).toBe(source);
  expect((await bucket.list()).objects).toHaveLength(2);
  expect((await app.dispatchFetch(origin + key)).status).toBe(404);
  expect((await app.dispatchFetch(origin + imageKey)).status).toBe(404);
  expect((await reader.fetch(url, { method: "HEAD" })).headers.get("content-length")).toBe(
    String(webp.length),
  );
  for (const path of ["thoughts", key, "", "images/thoughts/secret.webp"]) {
    expect((await reader.fetch(images + "/" + path)).status).toBe(404);
  }
  expect(
    (
      await reader.fetch(url, {
        method: "PUT",
        body: webp,
        headers: { authorization: "Bearer " + token },
      })
    ).status,
  ).toBe(404);

  const feed = await app.dispatchFetch(origin + "thoughts");
  expect(feed.headers.get("x-pure-image-origin")).toBe(images);
  expect(feed.headers.get("x-pure-worker")).toBe("publisher");
  expect(feed.headers.get("x-pure-target")).toBe(PURE_TARGET.value);
  expect(feed.headers.get("x-pure-publisher-origin")).toBe(new URL(origin).origin);
  expect(feed.headers.get("cache-control")).toBe("no-store");
  expect(feed.headers.get("access-control-allow-origin")).toBe("*");
  const { items } = (await feed.json()) as Feed;
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ key, version: receipt.version, date: "2026-12-31 18:23" });
  expect(items[0].html).toContain("<strong>好</strong>");
  expect(items[0].html).toContain('src="' + url + '"');
  expect(items[0].html).toContain('width="3"');
  expect(items[0].html).toContain('height="2"');
  expect(items[0].html).not.toMatch(/<script|href="javascript:/i);
});

test("concurrent authors cannot overwrite, and replay distinguishes a lost acknowledgement from a changed draft", async () => {
  const authors = [crypto.randomUUID(), crypto.randomUUID()];
  const responses = await Promise.all(
    authors.map((id) => put(key, note + id, { "idempotency-key": id })),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
  const winner = authors[responses.findIndex((r) => r.status === 201)];
  const headers = { "idempotency-key": winner };
  const replay = await put(key, note + winner, headers);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(await responses[authors.indexOf(winner)].json());
  expect((await put(key, note + "edit", headers)).status).toBe(412);
  const bucket = await app.getR2Bucket("BUCKET");
  expect(await (await bucket.get(key))?.text()).toBe(note + winner);
  const lookup = async () =>
    (
      (await (
        await app.dispatchFetch(origin + "thoughts?key=" + encodeURIComponent(key))
      ).json()) as Feed
    ).items[0];
  const confirmed = await lookup();
  await bucket.delete(key);
  expect(await lookup()).toBeUndefined();
  expect((await put(key, note + winner)).status).toBe(201);
  expect((await lookup()).version).not.toBe(confirmed.version);
});

test("date and key pagination does not lose same-minute entries across new posts or serve stale edits", async () => {
  const keys = Array.from({ length: 32 }, (_, i) => key.replace("1823", "post-" + i));
  await Promise.all(
    keys.map(async (path) => expect((await put(path, note + "same minute")).status).toBe(201)),
  );
  const first = await app.dispatchFetch(origin + "thoughts");
  const { items, next } = (await first.json()) as Feed;
  expect(items).toHaveLength(30);
  if (!next) throw new Error("Missing next cursor");
  expect((await put(key, note.replace("18:23", "18:24") + "newer")).status).toBe(201);
  const last = await app.dispatchFetch(origin + "thoughts?before=" + encodeURIComponent(next));
  const rest = (await last.json()) as Feed;
  expect(rest.next).toBeUndefined();
  const target = rest.items.at(-1)!;
  const url = origin + "thoughts?key=" + encodeURIComponent(target.key);
  expect(await (await app.dispatchFetch(url)).json()).toEqual({ items: [target] });
  expect((await app.dispatchFetch(origin + "thoughts?key=" + imageKey)).status).toBe(400);
  expect((await app.dispatchFetch(url + "&before=" + encodeURIComponent(next))).status).toBe(400);
  expect(await (await app.dispatchFetch(url.replace(".md", "-absent.md"))).json()).toEqual({
    items: [],
  });
  expect([...items, ...rest.items].map((item) => item.key).sort()).toEqual(keys.sort());
  const bucket = await app.getR2Bucket("BUCKET");
  await bucket.put(key, note.replace("18:23", "18:25") + "updated");
  const refreshed = await app.dispatchFetch(origin + "thoughts");
  expect(((await refreshed.json()) as Feed).items[0].html).toContain("updated");
  await bucket.delete(key);
  const removed = await app.dispatchFetch(origin + "thoughts");
  expect(await removed.text()).not.toContain("updated");
  await bucket.put(key, note.replace("18:23", "08:00") + "earlier");
  const reordered = await app.dispatchFetch(origin + "thoughts");
  expect(await reordered.text()).not.toContain("earlier");
});

test("a move and rollback preserve original Markdown, receipt bytes and media keys without trusting other hosts", async () => {
  const old = images + "/" + imageKey;
  const bytes = note + "旧图\n![](" + old + ")";
  const headers = {
    "idempotency-key": crypto.randomUUID(),
    "content-type": "text/markdown",
    authorization: "Bearer " + token,
  };
  await put(imageKey, webp);
  expect((await put(key, bytes, headers)).status).toBe(201);
  const moved = await app.getWorker("moved");
  const request = (path: string, body: string) =>
    moved.fetch(origin + path, { method: "PUT", body, headers });
  expect((await request(key, bytes)).status).toBe(200);
  const other = key.replace("1823", "other");
  for (const value of [
    old.replace("test/", "test.example/"),
    old + "?x",
    old.replace("img.", "img.fake@"),
    old.replace("12/31", "12/30"),
  ]) {
    expect((await request(other, note + "![](" + value + ")")).status).toBe(422);
  }
  const newer = nextImages + "/" + imageKey;
  expect((await request(other, note + "新图\n![](" + newer + ")")).status).toBe(201);
  const after = (await (await moved.fetch(origin + "thoughts")).json()) as Feed;
  const rollback = (await (await app.dispatchFetch(origin + "thoughts")).json()) as Feed;
  for (const [page, url] of [
    [after, newer],
    [rollback, old],
  ] as const) {
    expect(page.items).toHaveLength(2);
    for (const item of page.items) expect(item.html).toContain('src="' + url + '"');
  }
  const bucket = await app.getR2Bucket("BUCKET");
  await expect((await bucket.get(key))?.text()).resolves.toBe(bytes);
  expect((await bucket.list()).objects).toHaveLength(3);
});
