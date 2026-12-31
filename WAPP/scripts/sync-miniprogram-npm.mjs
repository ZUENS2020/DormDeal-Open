import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npmDir = path.join(root, "miniprogram_npm");

await rm(path.join(npmDir, "tdesign-miniprogram"), { recursive: true, force: true });
await mkdir(path.join(npmDir, "@dormdeal/contracts"), { recursive: true });
await build({
  entryPoints: [path.join(root, "node_modules/@dormdeal/contracts/src/index.ts")],
  outfile: path.join(root, "miniprogram_npm/@dormdeal/contracts/index.js"),
  bundle: true,
  format: "cjs",
  platform: "neutral",
  mainFields: ["module", "main"],
  target: "es2016",
  minify: true,
});
const chatSrc = path.join(root, "node_modules/@tencentcloud/chat");
const chatDst = path.join(npmDir, "@tencentcloud/chat");
await rm(chatDst, { recursive: true, force: true });
await mkdir(path.join(chatDst, "modules"), { recursive: true });
// Keep only runtime entry + Work-group module to stay under WeChat 2MB upload limit.
await cp(path.join(chatSrc, "package.json"), path.join(chatDst, "package.json"));
await cp(path.join(chatSrc, "index.js"), path.join(chatDst, "index.js"));
await cp(path.join(chatSrc, "modules/group-module.js"), path.join(chatDst, "modules/group-module.js"));
console.log("bundled shared contracts and copied Tencent Cloud Chat SDK for the WeChat runtime");
