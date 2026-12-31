import { View } from "image-size/types/view";
import { WEBP } from "image-size/types/webp";
import MarkdownIt from "markdown-it";

import { ownImageKey, type ImageSources } from "./media.ts";

export const maxImageSize = 5 * 1024 * 1024;
export const maxThoughtSize = 64 * 1024;

export function webpDimensions(bytes: Uint8Array) {
  if (bytes.length <= 30) return;
  const header = View.from(bytes);
  if (
    !WEBP.validate(header) ||
    header.u32le(4) !== bytes.length - 8 ||
    header.u32le(16) === 0 ||
    header.u32le(16) > bytes.length - 20
  )
    return;
  try {
    const { width, height } = WEBP.calculate(header);
    if (width && height) return width + "x" + height;
  } catch {
    return;
  }
}

const md = new MarkdownIt({ html: false, breaks: true });
const frontmatter =
  /^---\r?\ndate:[ \t]*(["']?)(\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d)\1[ \t]*\r?\n---\r?\n/;

export function parseThought(
  bytes: Uint8Array,
  day: string,
  sources: ImageSources,
  sizes?: Record<string, string>,
  mode: "web" | "offline" = "web",
) {
  let source;
  try {
    source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return;
  }

  const header = frontmatter.exec(source);
  if (!header || !header[2].startsWith(day)) return;
  const text = source.slice(header[0].length).trim();
  if (!text || text.includes("\0")) return;

  const tokens = md.parse(text, {});
  if (tokens.length === 0) return;
  const images = new Map<string, string>();
  const prefix = "images/thoughts/" + day.replaceAll("-", "/") + "/";
  for (const block of tokens) {
    for (const token of block.children ?? []) {
      if (token.type !== "image") continue;
      const url = token.attrGet("src");
      const key = typeof url === "string" && ownImageKey(url, sources);
      if (!key || !key.startsWith(prefix)) return;
      token.attrSet("src", (mode === "offline" ? "." : sources.origin) + "/" + key);
      const name = key.slice(key.lastIndexOf("/") + 1, -5);
      images.set(key, name);
      const dimensions = /^(\d+)x(\d+)$/.exec(sizes?.[name] ?? "");
      if (dimensions) {
        token.attrSet("width", dimensions[1]);
        token.attrSet("height", dimensions[2]);
      }
    }
  }

  const finalBlock = tokens.at(-2)?.children ?? [];
  const attachments = finalBlock.filter((token) => token.type === "image").length;
  return {
    date: header[2],
    images,
    attachments,
    render: () => md.renderer.render(tokens, md.options, {}),
  };
}
