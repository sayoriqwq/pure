import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readBuildOutput } from "@cloudflare/build-output-utils";
import { expect, it, onTestFinished } from "vitest";
import { prepareWorker } from "./cf-deploy.ts";

async function workspace() {
  const dir = await mkdtemp(join(tmpdir(), "pure-package-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

const site = { name: "pure", target: "target", release: "build" } as const;

it("keeps the initial site empty even with local pages present, then deploys only static files", async () => {
  const root = await workspace();
  const directory = join(root, "dist");
  await mkdir(directory);
  await writeFile(join(directory, "index.html"), "published");
  await writeFile(join(root, "draft.md"), "private");
  for (const initial of [true, false]) {
    const output = join(root, initial ? "initial" : "full");
    await prepareWorker(output, { ...site, directory: initial ? undefined : directory });
    const worker = (await readBuildOutput(output)).workers.default;
    expect(worker.config).toMatchObject({
      name: "pure",
      workersDev: true,
      previewUrls: false,
      assets: { htmlHandling: "drop-trailing-slash", notFoundHandling: "none" },
    });
    expect(worker.config).not.toHaveProperty("env");
    expect(worker.bundleDir).toBeUndefined();
    const assets = worker.assetsDir!;
    expect((await readdir(assets)).sort()).toEqual(
      initial ? ["pure-release.json"] : ["index.html", "pure-release.json"],
    );
    expect(JSON.parse(await readFile(join(assets, "pure-release.json"), "utf8"))).toEqual({
      site: "pure",
      target: "target",
      release: "build",
    });
  }
});

it("refuses to publish links to files outside the site", async () => {
  const root = await workspace();
  const directory = join(root, "dist");
  await mkdir(directory);
  await writeFile(join(root, "draft.md"), "private");
  await symlink(join(root, "draft.md"), join(directory, "outside.txt"));
  await expect(prepareWorker(root, { ...site, directory })).rejects.toThrow(/symlink/);
});
