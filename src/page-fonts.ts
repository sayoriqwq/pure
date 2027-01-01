import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import { parser } from "@lezer/html";
import { decodeHTML } from "entities";

const fromProject = createRequire(import.meta.url);
const subset: (font: Buffer, text: string, options: { targetFormat: "woff2" }) => Promise<Buffer> =
  fromProject("subset-font");

// Only rendered text contributes glyphs. Markdown source, image URLs and draft
// entries must not become part of a published page's font.
function runs(html: string) {
  const text = { regular: "", bold: "", mono: "", voice: "" };
  parser.parse(html).iterate({
    enter({ node, name, from, to }) {
      if (name !== "Text" && name !== "EntityReference" && name !== "CharacterReference") return;
      let run: keyof typeof text = "regular";
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.name !== "Element") continue;
        const tag = parent.firstChild;
        const key = tag?.getChild("TagName");
        if (!tag || !key) continue;
        const kind = html.slice(key.from, key.to).toLowerCase();
        if (/^(script|style|svg|noscript)$/.test(kind)) return;
        if (/^(pre|code)$/.test(kind)) run = "mono";
        if (run === "regular" && /^(h[2-6]|b|strong|th)$/.test(kind)) run = "bold";
        if (/\bfont-voice\b/.test(html.slice(tag.from, tag.to))) run = "voice";
      }
      text[run] += decodeHTML(html.slice(from, to));
    },
  });
  return text;
}

// Follow Fontsource's actual unicode ranges, including its separate punctuation
// and symbol faces. Merging these can change line breaks around Chinese quotes.
function family(stylesheet: string, name: string, weight: string, style = "normal") {
  const path = fromProject.resolve(stylesheet);
  const source = readFileSync(path, "utf8");
  const files = new Map<string, string>();
  for (const [, url, ranges] of source.matchAll(
    /src:\s*url\(([^)]+)\)[^;]+;\s*unicode-range:\s*([^;]+);/g,
  )) {
    const file = resolve(dirname(path), url);
    for (const [, first, last = first] of ranges.matchAll(/U\+([\da-f]+)(?:-([\da-f]+))?/gi)) {
      const end = parseInt(last, 16);
      for (let i = parseInt(first, 16); i <= end; i++) files.set(String.fromCodePoint(i), file);
    }
  }
  if (!files.size) throw new Error(`No font ranges in ${stylesheet}`);

  async function inline(text: string, primary?: Map<string, string>) {
    const groups = new Map<string, string>();
    for (const char of new Set(text)) {
      const file = files.get(char);
      if (file && !primary?.has(char)) groups.set(file, (groups.get(file) ?? "") + char);
    }
    const rules = [];
    for (const [file, chars] of groups) {
      // A Chinese-only page still uses Inter's metrics for its line boxes.
      // A space alone has no outline, so Chrome rejects that font. Keep one
      // outline without widening the unicode range exposed to the page.
      const blank = !chars.trim();
      if (blank && files.get("x") !== file) continue;
      const glyphs = blank ? chars + "x" : chars;
      const bytes = await subset(await readFile(file), glyphs, { targetFormat: "woff2" });
      const range = Array.from(chars, (c) => "U+" + c.codePointAt(0)!.toString(16)).join(",");
      rules.push(
        `@font-face{font-family:"${name}";font-weight:${weight};font-style:${style};font-display:block;unicode-range:${range};src:url(data:font/woff2;base64,${bytes.toString("base64")}) format("woff2")}`,
      );
    }
    return rules.join("");
  }
  return { files, inline };
}

// The four families ship under the OFL. See public/{reading-fonts,newsreader}-OFL.txt.
const inter = family("@fontsource-variable/inter/standard.css", "Inter Variable", "100 900");
const regular = family("@fontsource/noto-sans-sc/400.css", "Page SC", "400");
const bold = family("@fontsource/noto-sans-sc/600.css", "Page SC", "600");
const newsreader = family(
  "@fontsource-variable/newsreader/standard-italic.css",
  "Newsreader Variable",
  "200 800",
  "italic",
);
const jetbrains = family(
  "@fontsource-variable/jetbrains-mono/index.css",
  "JetBrains Mono Variable",
  "100 800",
);

export async function pageFonts(html: string, feed: boolean) {
  const text = runs(html);
  // The browser supplies numbered list markers and the feed's month labels.
  const markers = html.includes("<ol") ? "0123456789. " : " ";
  const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
  const labels = feed
    ? "January February March April May June July August September October November December Today 0123456789, clear all (B) soften"
    : text.voice;
  const css = await Promise.all([
    inter.inline(feed ? ascii : text.regular + text.bold + markers),
    newsreader.inline(labels),
    jetbrains.inline(text.mono),
    regular.inline(text.regular, inter.files),
    bold.inline(text.bold, inter.files),
  ]);
  return css.join("");
}
