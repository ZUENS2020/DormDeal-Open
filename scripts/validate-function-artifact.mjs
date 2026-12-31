import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Copy outside the workspace so ancestor node_modules cannot mask an incomplete upload.
// Dereferencing also tests that the deployment does not rely on pnpm symlink semantics.
export async function validateFunctionArtifact(directory) {
  const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
  for (const dependency of ["wx-server-sdk", "@cloudbase/node-sdk"]) {
    if (!manifest.dependencies?.[dependency]) {
      throw new Error(`${manifest.name}: missing production dependency ${dependency}`);
    }
  }
  const isolated = await mkdtemp(path.join(tmpdir(), "dormdeal-function-check-"));
  try {
    await cp(directory, isolated, { recursive: true, dereference: true });
    execFileSync(
      process.execPath,
      [
        "-e",
        `
      const path = require('node:path');
      const { createRequire } = require('node:module');
      const root = process.cwd();
      const local = createRequire(path.join(root, 'index.js'));
      for (const dependency of ['wx-server-sdk', '@cloudbase/node-sdk']) {
        const resolved = local.resolve(dependency);
        if (!resolved.startsWith(root + path.sep)) throw new Error('dependency escaped artifact: ' + dependency);
        local(dependency);
      }
      if (typeof local('./index.js').main !== 'function') throw new Error('missing index.main handler');
    `,
      ],
      {
        cwd: isolated,
        env: { PATH: process.env.PATH, NODE_ENV: "production" },
        timeout: 30_000,
        stdio: "pipe",
      },
    );
  } finally {
    await rm(isolated, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2])
    throw new Error("Usage: node scripts/validate-function-artifact.mjs <function-directory>");
  await validateFunctionArtifact(path.resolve(process.argv[2]));
  console.log("isolated function artifact ok");
}
