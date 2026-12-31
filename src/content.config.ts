import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const base = pathToFileURL(resolve(process.env.PURE_CONTENT_DIR || "examples/content"));

const posts = defineCollection({
  loader: glob({
    base,
    pattern: "posts/**/*.md",
    generateId({ entry }) {
      return entry;
    },
  }),
  schema: z.object({
    title: z.string().trim().min(1),
    date: z.union([z.date().transform((d) => d.toISOString().slice(0, 10)), z.iso.date()]),
    slug: z.string().optional(),
    draft: z.boolean().default(false),
  }),
});

const profile = defineCollection({
  loader: glob({ base, pattern: "about.md", generateId: () => "about" }),
});

export const collections = { posts, profile };
