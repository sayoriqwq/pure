import { hash } from "node:crypto";
import { resolve } from "node:path";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

import { imageSources, imageOrigin } from "./worker/r2-upload/media.ts";

const { PURE_CONTENT_DIR, IMAGE_ORIGIN, IMAGE_ALIASES, PUBLIC_WORKER_URL } = process.env;
const sources = imageSources(IMAGE_ORIGIN, IMAGE_ALIASES);
if (
  PURE_CONTENT_DIR &&
  (!sources ||
    !imageOrigin(PUBLIC_WORKER_URL) ||
    PUBLIC_WORKER_URL === sources.origin ||
    sources.aliases.includes(PUBLIC_WORKER_URL))
) {
  throw new Error(
    "Set distinct HTTPS roots for PUBLIC_WORKER_URL, IMAGE_ORIGIN and any IMAGE_ALIASES",
  );
}

export default defineConfig({
  cacheDir:
    process.env.PURE_BUILD_CACHE ??
    (PURE_CONTENT_DIR
      ? "./node_modules/.astro-" + hash("sha256", resolve(PURE_CONTENT_DIR)).slice(0, 16)
      : "./node_modules/.astro"),
  prerenderConflictBehavior: "error",
  markdown: {
    shikiConfig: { themes: { light: "github-light", dark: "github-dark" }, defaultColor: false },
  },
  integrations: [mdx(), react()],
  vite: { plugins: [tailwindcss()] },
});
