import { parser } from "@lezer/html";
import { imageSize } from "image-size";
import { ownImageKey, type ImageSources } from "../worker/r2-upload/media";

// WebP stores both dimensions in the first 30 bytes. Some image hosts ignore Range.
async function sizeAttributes(url: string): Promise<string> {
  try {
    const response = await fetch(url, {
      headers: { Range: "bytes=0-29" },
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok || response.headers.get("content-type") !== "image/webp" || !response.body) {
      await response.body?.cancel();
      return "";
    }
    const reader = response.body.getReader({ mode: "byob" });
    try {
      const { value } = await reader.read(new Uint8Array(30), { min: 30 });
      if (!value) return "";
      const { type, width, height } = imageSize(value);
      if (type === "webp" && width && height) return ` width="${width}" height="${height}"`;
    } finally {
      await reader.cancel();
    }
  } catch {
    // Sizing is optional. Keep the original image usable if the host is unavailable.
  }
  return "";
}

export async function articleImages(html: string, sources: ImageSources) {
  const sizes = new Map<string, Promise<string>>();
  const output: (string | Promise<string>)[] = [];
  let start = 0;
  parser.parse(html).iterate({
    enter({ name, node }) {
      if (name !== "OpenTag" && name !== "SelfClosingTag") return;
      const tag = node.getChild("TagName");
      if (!tag || html.slice(tag.from, tag.to).toLowerCase() !== "img") return;
      const attributes = node.getChildren("Attribute");
      for (const attr of attributes) {
        const key = attr.getChild("AttributeName");
        if (!key || html.slice(key.from, key.to).toLowerCase() !== "src") continue;
        const value = attr.getChild("AttributeValue") ?? attr.getChild("UnquotedAttributeValue");
        if (!value) return;
        const quote = value.name === "AttributeValue" ? 1 : 0;
        const from = value.from + quote;
        const to = value.to - quote;
        const path = ownImageKey(html.slice(from, to), sources);
        if (!path?.startsWith("posts/")) return;
        const url = sources.origin + "/" + path;
        const sized = attributes.some((attr) => {
          const key = attr.getChild("AttributeName");
          return key && /^(width|height)$/i.test(html.slice(key.from, key.to));
        });
        if (!sized) {
          const size = sizes.get(url) ?? sizeAttributes(url);
          sizes.set(url, size);
          output.push(html.slice(start, tag.to), size);
          start = tag.to;
        }
        output.push(html.slice(start, from), url);
        start = to;
        return;
      }
    },
  });
  output.push(html.slice(start));
  return (await Promise.all(output)).join("");
}
