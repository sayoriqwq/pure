import { parser } from "@lezer/html";
import { ownImageKey, type ImageSources } from "../worker/r2-upload/media";

export function articleImages(html: string, sources: ImageSources) {
  let start = 0;
  let output = "";
  parser.parse(html).iterate({
    enter({ name, node }) {
      if (name !== "OpenTag" && name !== "SelfClosingTag") return;
      const tag = node.getChild("TagName");
      if (!tag || html.slice(tag.from, tag.to).toLowerCase() !== "img") return;
      for (const attr of node.getChildren("Attribute")) {
        const key = attr.getChild("AttributeName");
        if (!key || html.slice(key.from, key.to).toLowerCase() !== "src") continue;
        const value = attr.getChild("AttributeValue") ?? attr.getChild("UnquotedAttributeValue");
        if (!value) return;
        const quote = value.name === "AttributeValue" ? 1 : 0;
        const from = value.from + quote;
        const to = value.to - quote;
        const path = ownImageKey(html.slice(from, to), sources);
        if (!path?.startsWith("posts/")) return;
        output += html.slice(start, from) + sources.origin + "/" + path;
        start = to;
        return;
      }
    },
  });
  return output + html.slice(start);
}
