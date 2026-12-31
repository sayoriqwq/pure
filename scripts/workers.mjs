import { isCancel, password, text } from "@clack/prompts";
import { deploy } from "../worker/r2-upload/deploy.mjs";
import { initialize } from "./site.ts";

function answer(value) {
  if (isCancel(value)) process.exit(0);
  return value.trim();
}

async function confirm(message) {
  const value = await text({ message: message + "请输入 yes，其他输入退出", defaultValue: "no" });
  if (answer(value) !== "yes") process.exit(0);
}

async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  if (extra.length || !["plan", "setup"].includes(mode))
    throw new Error("使用 pnpm workers:plan 试打包，或 pnpm workers:setup 逐项检查并部署。");
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("请在交互式终端运行。");

  const account = answer(
    await text({
      message: "Cloudflare Account ID（与 pure 桶同一账号）",
      validate: (value) =>
        /^[a-f0-9]{32}$/.test(value?.trim() ?? "") ? undefined : "请填 32 位 Account ID",
    }),
  );
  const subdomain = answer(
    await text({
      message: "账号子域（如 example.workers.dev）",
      validate: (value) =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.workers\.dev)?$/.test(value?.trim() ?? "")
          ? undefined
          : "只填账号子域，不带 https:// 或服务名",
    }),
  ).replace(/\.workers\.dev$/, "");
  const target = {
    CLOUDFLARE_ACCOUNT_ID: account,
    R2_BUCKET: "pure",
    IMAGE_ORIGIN: `https://pure-images.${subdomain}.workers.dev`,
    PUBLIC_WORKER_URL: `https://pure-publisher.${subdomain}.workers.dev`,
  };
  console.log(`站点 https://pure.${subdomain}.workers.dev`);
  console.log("图片", target.IMAGE_ORIGIN);
  console.log("发布", target.PUBLIC_WORKER_URL);
  console.log("私有桶", target.R2_BUCKET);

  const roles = ["images", "publisher"];
  for (const role of roles) console.log(await deploy(target, [role, "--dry-run"]));
  console.log(await initialize(target, "--dry-run"));
  if (mode === "plan") return console.log("试打包完成，未部署。");

  const token = answer(await password({ message: "临时 Worker 部署令牌（仅本次使用）" }));
  if (!token) throw new Error("未输入部署令牌，已停止。");
  const env = { ...target, CLOUDFLARE_API_TOKEN: token };
  for (const role of roles) {
    console.log(await deploy(env, [role, "--check"]));
    await confirm(`部署 pure-${role} `);
    console.log(await deploy(env, [role]));
  }
  const status = await initialize(env, "--check");
  console.log(status);
  if (status.startsWith("Already initialized")) return;
  await confirm("初始化 pure 站点（仅识别文件）");
  console.log(await initialize(env, "--create"));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
