import { parser } from "@lezer/html";

type Node = ReturnType<typeof parser.parse>["topNode"];

function photoLink(html: string, tag: Node) {
  const attributes = new Map<string, string>();
  for (const attr of tag.getChildren("Attribute")) {
    const name = attr.getChild("AttributeName");
    const value = attr.getChild("AttributeValue");
    if (name && value) {
      attributes.set(
        html.slice(name.from, name.to).toLowerCase(),
        html.slice(value.from + 1, value.to - 1),
      );
    }
  }
  const src = attributes.get("src");
  if (!src || !/^(?:https?:\/\/|\/(?!\/))[^"<>\s]+$/i.test(src)) return;
  const width = Number(attributes.get("width"));
  const height = Number(attributes.get("height"));
  const sized = width > 0 && height > 0 && Number.isFinite(width + height);
  const size = sized ? ` style="--width:${width}px;--aspect:${width / height}"` : "";
  const shape = !sized ? "auto" : width < height ? "portrait" : "landscape";
  return `<a data-photo="${shape}" data-astro-reload href="${src}"${size}>${html.slice(tag.from, tag.to)}</a>`;
}

// Preserve the HTML generated for code, linked images and Astro assets.
export function articleMarkup(html: string) {
  if (!html.includes("||") && !html.includes("<img")) return html;
  const parts: string[] = [];
  let start = 0;
  function replace(from: number, to: number, text: string) {
    parts.push(html.slice(start, from), text);
    start = to;
  }
  parser.parse(html).iterate({
    enter({ name, node, from, to }) {
      if (name === "Element") {
        const tag = node.firstChild;
        const key = tag?.getChild("TagName");
        if (!key || !tag) return;
        const kind = html.slice(key.from, key.to).toLowerCase();
        if (
          /^(a|code|pre|kbd|samp|script|style|textarea|button|summary|table|svg|math|h[1-6])$/.test(
            kind,
          )
        )
          return false;
        if (kind === "p") {
          const image = node.getChild("Element")?.firstChild;
          const end = node.getChild("CloseTag");
          if (
            image &&
            end &&
            html.startsWith("<img ", image.from) &&
            !html.slice(tag.to, image.from).trim() &&
            !html.slice(image.to, end.from).trim()
          ) {
            const link = photoLink(html, image);
            if (link) replace(image.from, image.to, link);
            return false;
          }
        }
      }
      if (name !== "Text" || from < start || !html.slice(from, to).includes("||")) return;
      // An escaped character such as &amp; splits one phrase into several nodes.
      let end = node;
      while (
        end.nextSibling &&
        (end.nextSibling.name === "EntityReference" || end.nextSibling.name === "Text")
      ) {
        end = end.nextSibling;
      }
      const marked = html
        .slice(from, end.to)
        .replace(
          /(?<!\|)\|\|(?!\s)([^|\r\n]+?)(?<!\s)\|\|(?!\|)/g,
          '<span class="spoiler">$1</span>',
        );
      replace(from, end.to, marked);
    },
  });
  return parts.join("") + html.slice(start);
}
