import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("the private build remaps only owned article images and never ships drafts or local samples", async () => {
  const folder = await mkdtemp(join(tmpdir(), "pure-reading-"));
  const base = join(folder, "content");
  const posts = join(base, "posts/2026/12");
  const out = join(folder, "dist");
  const key = "posts/2026/12/first/abcdef123456.webp";
  const url = "https://old.test/" + key;
  const output = "https://new.test/" + key;
  try {
    await mkdir(posts, { recursive: true });
    await writeFile(join(base, "about.md"), "试读");
    await writeFile(
      join(posts, "first.md"),
      [
        "---",
        "title: 早晨",
        "date: 2026-12-31",
        "---",
        "",
        "![inline](" + url + ")",
        "![ref][photo]",
        "",
        '<img alt="raw" src="' + url + '">',
        "",
        "![external](https://old.test.example/" + key + ")",
        "![other](https://old.test/photo.webp)",
        "`" + url + "`",
        "",
        "[photo]: " + url,
      ].join("\n"),
    );
    await writeFile(
      join(posts, "private.md"),
      "---\ntitle: SECRET\ndate: 2026-12-31\ndraft: true\n---\nprivate",
    );
    execFileSync("node_modules/.bin/astro", ["build", "--outDir", out], {
      stdio: "pipe",
      env: {
        ...process.env,
        PURE_CONTENT_DIR: base,
        PURE_BUILD_CACHE: join(folder, "cache"),
        PUBLIC_WORKER_URL: "https://feed.test",
        IMAGE_ALIASES: "https://old.test",
        IMAGE_ORIGIN: "https://new.test",
      },
    });
    const html = await readFile(join(out, "first/index.html"), "utf8");
    expect(
      html.match(/<img [^>]+>/g)?.filter((tag) => tag.includes('src="' + output + '"')),
    ).toHaveLength(3);
    expect(html).toContain('src="https://old.test.example/' + key + '"');
    expect(html).toContain('src="https://old.test/photo.webp"');
    expect(html).toContain("<code>" + url + "</code>");
    const files = await readdir(out);
    expect(files).not.toContain("reading-sample");
    expect(files).not.toContain("private");
    expect(await readFile(join(out, "index.html"), "utf8")).not.toContain("SECRET");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}, 30000);
