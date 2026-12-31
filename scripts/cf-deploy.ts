import { spawn, type SpawnOptions } from "node:child_process";
import { once } from "node:events";
import { lstat, mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  getWorkerAssetsDir,
  getWorkerBundleDir,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from "@cloudflare/build-output-utils";
import { z } from "astro/zod";
import { bindings } from "cf/config";
import type { cloudflareCredentials } from "./targets.ts";

type Credentials = z.infer<typeof cloudflareCredentials>;
type Service = {
  name: string;
  entrypoint: string;
  bucket: string;
  vars: Record<string, string>;
};

export const siteName = "pure";
export const markerFile = "pure-release.json";
type Site = { name: typeof siteName; target: string; release: string; directory?: string };

const bin = resolve(import.meta.dirname, "../node_modules/.bin");

async function run(
  name: "esbuild" | "cf",
  args: string[],
  options: SpawnOptions,
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const child = spawn(join(bin, name), args, { ...options, killSignal: "SIGKILL" });
  let output = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });
  let timer: NodeJS.Timeout | undefined;
  const stop = () => {
    child.kill("SIGTERM");
    timer = setTimeout(() => child.kill("SIGKILL"), 3000).unref();
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const [code, reason] = await once(child, "close");
    if (code !== 0 || child.killed || signal?.aborted) {
      const hint = name === "cf" ? " Check Deployments before retrying." : "";
      throw new Error(
        name + " failed (" + (reason ?? (code ? "exit " + code : "interrupted")) + ")." + hint,
      );
    }
    return output;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

export function bundleWorker(entrypoint: string, signal?: AbortSignal) {
  return run(
    "esbuild",
    [entrypoint, "--bundle", "--format=esm", "--target=es2022"],
    { env: { PATH: process.env.PATH }, timeout: 60_000, stdio: ["ignore", "pipe", "inherit"] },
    signal,
  );
}

export async function prepareWorker(root: string, options: Service | Site, signal?: AbortSignal) {
  const base = {
    name: options.name,
    compatibilityDate: "2026-01-01",
    workersDev: true,
    previewUrls: false,
  };
  await writeRootConfig({ root, buildContext: { mode: "production", isPreview: false } });
  if ("entrypoint" in options) {
    const dir = getWorkerBundleDir(root);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "index.js"), await bundleWorker(options.entrypoint, signal));
    const text = Object.entries(options.vars).map(([key, value]) => [key, bindings.text(value)]);
    await writeWorkerConfig({
      root,
      config: {
        ...base,
        env: { ...Object.fromEntries(text), BUCKET: bindings.r2({ name: options.bucket }) },
      },
      manifest: {
        type: "complete",
        mainModule: "index.js",
        modules: { "index.js": { type: "esm" } },
      },
    });
    return;
  }

  const assets = getWorkerAssetsDir(root);
  if (options.directory) {
    const sourceDirectory = resolve(options.directory);
    if (!(await lstat(sourceDirectory)).isDirectory()) throw new Error("Expected a site directory");
    await writeAssets({
      root,
      sourceDirectory,
      async filter(path) {
        signal?.throwIfAborted();
        if ((await lstat(join(sourceDirectory, path))).isSymbolicLink())
          throw new Error("Site contains a symlink");
        return true;
      },
    });
  } else {
    await mkdir(assets, { recursive: true });
  }
  await writeFile(
    join(assets, markerFile),
    JSON.stringify({ site: siteName, target: options.target, release: options.release }),
    { flag: "wx" },
  );
  await writeWorkerConfig({
    root,
    config: { ...base, assets: { htmlHandling: "drop-trailing-slash", notFoundHandling: "none" } },
  });
}

export async function deployWorker(options: Service | Site, credentials?: Credentials) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await using temp = await mkdtempDisposable(join(tmpdir(), "pure-cf-"));
    const root = temp.path;
    await prepareWorker(root, options, controller.signal);
    const output = join(root, "cf.jsonl");
    const args = ["deploy", "--prebuilt", "--no-provision"];
    if (!credentials) args.push("--dry-run");
    await run(
      "cf",
      args,
      {
        cwd: root,
        timeout: 10 * 60_000,
        stdio: credentials ? "ignore" : "inherit",
        env: {
          PATH: process.env.PATH,
          HOME: root,
          CI: "true",
          WRANGLER_SEND_METRICS: "false",
          WRANGLER_OUTPUT_FILE_PATH: output,
          CLOUDFLARE_ACCOUNT_ID: credentials?.CLOUDFLARE_ACCOUNT_ID,
          CLOUDFLARE_API_TOKEN: credentials?.CLOUDFLARE_API_TOKEN,
        },
      },
      controller.signal,
    );
    const entries = (await readFile(output, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const receipt = z
      .object({
        type: z.literal("deploy"),
        version: z.literal(1),
        worker_name: z.literal(options.name),
        worker_name_overridden: z.literal(false),
        version_id: credentials ? z.string().min(1) : z.null(),
      })
      .parse(entries.find((entry) => entry.type === "deploy"));
    controller.signal.throwIfAborted();
    return receipt.version_id;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
