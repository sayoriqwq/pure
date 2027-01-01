import { afterEach, expect, test, vi } from "vitest";
import { articleImages } from "../src/article-images";

const sources = { origin: "https://images.test", aliases: ["https://old.test"] };
const key = "/posts/2027/01/window-test/abcdef123456.webp";
const url = sources.origin + key;
const old = sources.aliases[0] + key;

afterEach(() => vi.unstubAllGlobals());

test("the first paint reserves room for an owned WebP, even without aliases", async () => {
  const webp = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAEAdQlZIVpPKBiOh/AAA=", "base64");
  const request = vi.fn(
    async () => new Response(webp, { headers: { "Content-Type": "image/webp" } }),
  );
  vi.stubGlobal("fetch", request);
  const image = `<img alt="01" src="${url}">`;
  const html = await articleImages(image + image, { ...sources, aliases: [] });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    url,
    expect.objectContaining({ redirect: "error" }),
  );
  expect(html.match(/width="3" height="2"/g)).toHaveLength(2);
  expect(html).toContain('alt="01"');
});

test("image failures leave usable URLs and only the designated image host is queried", async () => {
  const request = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", request);
  const untouched = `<img src="https://others.test${key}"><img src="${url}" width="80"><code>${old}</code>`;
  expect(await articleImages(untouched, sources)).toBe(untouched);
  expect(request).not.toHaveBeenCalled();
  expect(await articleImages(`<img src="${old}">`, sources)).toBe(`<img src="${url}">`);
  expect(request).toHaveBeenCalledExactlyOnceWith(url, expect.anything());
});
