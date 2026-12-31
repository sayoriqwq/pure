import { join } from "node:path";
import { Miniflare } from "miniflare";
import { bundleWorker } from "../../scripts/cf-deploy.ts";

const token = crypto.randomUUID();
const contents = await bundleWorker(join(import.meta.dirname, "index.ts"));
const app = new Miniflare({
  host: "127.0.0.1",
  port: 8787,
  cf: false,
  enableDevRegistry: false,
  workers: [
    {
      config: {
        name: "pure-local",
        compatibilityDate: "2026-01-01",
        manifest: {
          mainModule: "index.mjs",
          modules: { "index.mjs": { type: "esm", contents } },
        },
        env: {
          BUCKET: { type: "r2", name: "pure-local" },
          IMAGE_ORIGIN: { type: "text", value: "https://img.example.invalid" },
          PUBLISH_TOKEN: { type: "text", value: token },
        },
      },
    },
  ],
});

console.log(`Local publisher (temporary R2) · ${await app.ready}thoughts`);
console.log(`Session-only PUBLISH_TOKEN=${token}`);
