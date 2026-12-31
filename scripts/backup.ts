import { GetObjectCommand, paginateListObjectsV2, S3Client } from "@aws-sdk/client-s3";
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "astro/zod";
import { imageSources, thoughtDay } from "../worker/r2-upload/media.ts";
import {
  maxImageSize,
  maxThoughtSize,
  parseThought,
  webpDimensions,
} from "../worker/r2-upload/content.ts";

export async function snapshot(
  client: S3Client,
  bucket: string,
  origin: string,
  directory: string,
  aliases?: string,
) {
  const sources = imageSources(origin, aliases);
  if (!sources) throw new Error("Check IMAGE_ORIGIN and IMAGE_ALIASES");

  await mkdir(directory, { recursive: true });
  const started = new Date().toISOString().replaceAll(":", "-");
  const staging = await mkdtemp(join(directory, ".partial-"));
  const images = new Set<string>();
  const offline = join(staging, "index.html");
  let entries = 0;
  async function read(key: string, limit: number, tag?: string) {
    const { Body, ContentLength } = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, IfMatch: tag }),
    );
    if (!Body || !ContentLength || ContentLength > limit)
      throw new Error("Unexpected R2 object size");
    const bytes = await Body.transformToByteArray();
    if (bytes.length !== ContentLength) throw new Error("Incomplete download");
    const path = join(staging, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes, { flag: "wx" });
    return bytes;
  }
  try {
    await writeFile(
      offline,
      `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'">
<title>Pure · 离线快照</title>
<style>body{margin:4em auto;max-width:40em;padding:0 1.5em;color:#474542;background:#faf9f7;font:1em/1.8 system-ui;overflow-wrap:anywhere}article{margin-bottom:3em}img{max-width:100%;max-height:50vh}pre{overflow:auto}a{color:inherit}</style>
`,
    );
    for await (const page of paginateListObjectsV2(
      { client },
      { Bucket: bucket, Prefix: "thoughts/" },
    )) {
      for (const { Key, ETag } of page.Contents ?? []) {
        const day = Key && thoughtDay(Key);
        if (!day || !Key || !ETag) throw new Error("Unexpected entry in thoughts/");
        const thought = parseThought(
          await read(Key, maxThoughtSize, ETag),
          day,
          sources,
          undefined,
          "offline",
        );
        if (!thought) throw new Error("Invalid thought or image link");
        for (const key of thought.images.keys()) images.add(key);
        await appendFile(
          offline,
          `<article><a href="./${Key}">${thought.date}</a>${thought.render()}</article>\n`,
        );
        entries++;
      }
    }
    for (const key of images) {
      if (!webpDimensions(await read(key, maxImageSize))) throw new Error("Invalid WebP");
    }
    if (!entries) throw new Error("No thoughts found. Check the selected bucket.");
    await appendFile(offline, "</html>");
    const path = join(directory, started);
    await rename(staging, path);
    return { path, entries, images: images.size };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3) throw new Error("Usage: pnpm backup <snapshot-directory>");
  const env = z
    .object({
      CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[a-f0-9]{32}$/),
      R2_BUCKET: z.string().regex(/^[a-z0-9-]+$/),
      IMAGE_ORIGIN: z.string(),
      IMAGE_ALIASES: z.string().optional(),
      R2_READ_ACCESS_KEY_ID: z.string().min(1),
      R2_READ_SECRET_ACCESS_KEY: z.string().min(1),
    })
    .parse(process.env);
  const client = new S3Client({
    endpoint: "https://" + env.CLOUDFLARE_ACCOUNT_ID + ".r2.cloudflarestorage.com",
    region: "auto",
    credentials: {
      accessKeyId: env.R2_READ_ACCESS_KEY_ID,
      secretAccessKey: env.R2_READ_SECRET_ACCESS_KEY,
    },
  });
  try {
    console.log(
      await snapshot(
        client,
        env.R2_BUCKET,
        env.IMAGE_ORIGIN,
        resolve(process.argv[2]),
        env.IMAGE_ALIASES,
      ),
    );
  } finally {
    client.destroy();
  }
}
