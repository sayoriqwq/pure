import { S3Client } from "@aws-sdk/client-s3";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { snapshot } from "./backup.ts";

test("the snapshot preserves source and linked WebP, a missing image leaves the last copy intact", async () => {
  const folder = await mkdtemp(join(tmpdir(), "pure-snapshot-"));
  const key = "thoughts/2026/12/31/1000.md";
  const image = "images/thoughts/2026/12/31/1000-123456789abc.webp";
  const md = "---\ndate: 2026-12-31 10:00\n---\n\n窗边\n![](https://img.example/" + image + ")";
  const webp = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAEAdQlZIVpPKBiOh/AAA=", "base64");
  let missing = false;
  const methods = new Set<string>();
  const server = createServer((req, res) => {
    methods.add(req.method!);
    const path = req.url?.split("?")[0];
    if (path === "/store/")
      res.end(
        "<ListBucketResult><Contents><Key>" +
          key +
          '</Key><ETag>"abc"</ETag></Contents><IsTruncated>false</IsTruncated></ListBucketResult>',
      );
    else if (path === "/store/" + key && req.headers["if-match"] === '"abc"') res.end(md);
    else if (path === "/store/" + image && !missing) res.end(webp);
    else res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = server.address();
  if (!endpoint || typeof endpoint === "string") throw new Error("Missing loopback port");
  const client = new S3Client({
    endpoint: "http://127.0.0.1:" + endpoint.port,
    region: "auto",
    forcePathStyle: true,
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });
  try {
    const run = () =>
      snapshot(client, "store", "https://new.example", folder, "https://img.example");
    const { path } = await run();
    const offline = await readFile(join(path, "index.html"), "utf8");
    expect(offline).toContain('src="./' + image + '"');
    expect(offline).not.toContain("https://img.example");
    await expect(snapshot(client, "store", "https://new.example", folder)).rejects.toThrow();
    missing = true;
    await expect(run()).rejects.toThrow();
    expect(await readdir(folder)).toHaveLength(1);
    expect(await readFile(join(path, key), "utf8")).toBe(md);
    expect(await readFile(join(path, image))).toEqual(webp);
    expect([...methods]).toEqual(["GET"]);
  } finally {
    client.destroy();
    server.close();
    await rm(folder, { recursive: true, force: true });
  }
});
