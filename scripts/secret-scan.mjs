import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const skipDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  ".agents",
  "coverage",
]);

const skipFiles = new Set(["pnpm-lock.yaml", "secret-scan.mjs"]);

const patterns = [
  { name: "tencent-secret-id", re: /AKID[A-Za-z0-9]{13,}/g },
  { name: "private-key-block", re: /-----BEGIN (RSA |EC )?PRIVATE KEY-----/g },
  { name: "generic-secret-assignment", re: /(SECRET_KEY|SecretKey|HMAC_SECRET)\s*[:=]\s*['"][^'"]{8,}['"]/g },
];

async function walk(dir, files = []) {
  const entries = await readdir(dir);
  for (const name of entries) {
    if (skipDirs.has(name) || name.startsWith(".pnpm")) continue;
    const full = path.join(dir, name);
    const info = await stat(full);
    if (info.isDirectory()) {
      await walk(full, files);
    } else if (
      info.isFile() &&
      !skipFiles.has(name) &&
      !name.endsWith(".png") &&
      !name.endsWith(".lock")
    ) {
      files.push(full);
    }
  }
  return files;
}

const files = await walk(root);
const hits = [];

for (const file of files) {
  const rel = path.relative(root, file);
  if (rel.startsWith(".")) continue;
  const text = await readFile(file, "utf8");
  for (const { name, re } of patterns) {
    re.lastIndex = 0;
    if (re.test(text)) {
      hits.push(`${rel} (${name})`);
    }
  }
}

if (hits.length > 0) {
  console.error("secret-scan failed:\n" + hits.map((h) => `  ${h}`).join("\n"));
  process.exit(1);
}

console.log(`secret-scan ok (${files.length} files)`);
