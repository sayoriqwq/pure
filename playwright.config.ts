import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const baseURL = "http://127.0.0.1:4621";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.PURE_CHROMIUM || (existsSync(chrome) ? chrome : undefined),
    },
  },
  webServer: {
    command:
      "pnpm exec astro build --outDir .astro/browser && pnpm exec astro preview --ignore-lock --outDir .astro/browser --host 127.0.0.1 --port 4621",
    env: { PUBLIC_WORKER_URL: "https://feed.example.test", PURE_CONTENT_DIR: "" },
    url: baseURL,
  },
});
