import { getCollection, render, type CollectionEntry } from "astro:content";
import { imageSources } from "../worker/r2-upload/media";
import { articleImages } from "./article-images";

export async function renderProse(entry: CollectionEntry<"posts" | "profile">) {
  const { rendered } = entry;
  const sources = imageSources(process.env.IMAGE_ORIGIN, process.env.IMAGE_ALIASES);
  if (!rendered || !sources || !/<img\b/i.test(rendered.html)) return render(entry);
  return render({
    ...entry,
    rendered: { ...rendered, html: await articleImages(rendered.html, sources) },
  });
}

export async function publishedPosts() {
  const posts = await getCollection("posts", ({ data }) => !data.draft);
  const used = new Set(["about", "thoughts", "index"]);
  return posts
    .map((entry) => {
      const match = /^posts\/(\d{4})\/(\d{2})\/([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(entry.id);
      if (!match || match[1] + "-" + match[2] !== entry.data.date.slice(0, 7)) {
        throw new Error("Expected posts/YYYY/MM/<slug>.md matching the publication date");
      }
      const slug = match[3];
      if (
        used.has(slug) ||
        slug.length > 80 ||
        (entry.data.slug !== undefined && slug !== entry.data.slug)
      ) {
        throw new Error("Duplicate, reserved or inconsistent post slug");
      }
      used.add(slug);
      return { slug, entry };
    })
    .sort(
      (a, b) => b.entry.data.date.localeCompare(a.entry.data.date) || a.slug.localeCompare(b.slug),
    );
}
