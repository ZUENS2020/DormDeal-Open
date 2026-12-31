import { build } from "esbuild";
import path from "node:path";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { packageFunctionDependencies } from "./package-function-dependencies.mjs";
import { validateFunctionArtifact } from "./validate-function-artifact.mjs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const functions = ["miniapp-api", "admin-api", "worker", "cron", "webhook-ingress"];

const alias = {
  "@dormdeal/contracts": path.join(root, "packages/contracts/src/index.ts"),
  "@dormdeal/domain": path.join(root, "packages/domain/src/index.ts"),
  "@dormdeal/shared": path.join(root, "packages/shared/src/index.ts"),
  "@dormdeal/runtime": path.join(root, "cloudfunctions/runtime/mysql.ts"),
};

const artifactRoot = path.join(root, "dist/cloudfunctions");
await rm(artifactRoot, { recursive: true, force: true });
await rm(path.join(root, "dist/cloudbaserc.json"), { force: true });

await Promise.all(
  functions.map((name) =>
    build({
      absWorkingDir: root,
      entryPoints: [path.join(root, "cloudfunctions", name, "src/index.ts")],
      bundle: true,
      platform: "node",
      target: "node18",
      format: "cjs",
      outfile: path.join(root, "cloudfunctions", name, "index.js"),
      sourcemap: false,
      alias,
      external: ["wx-server-sdk", "@cloudbase/node-sdk"],
      logLevel: "info",
    }),
  ),
);

// Production artifacts include SDKs: uploading index.js alone is not deployable.
await mkdir(artifactRoot, { recursive: true });
try {
  for (const name of functions) {
    const destination = path.join(artifactRoot, name);
    await mkdir(destination);
    // Explicit allowlist: no source, local env files or development tools in uploads.
    for (const file of ["index.js", "package.json"]) {
      await cp(path.join(root, "cloudfunctions", name, file), path.join(destination, file));
    }
    if (name === "worker")
      await cp(
        path.join(root, "cloudfunctions", name, "config.json"),
        path.join(destination, "config.json"),
      );
    await packageFunctionDependencies(path.join(root, "cloudfunctions", name), destination);
    await validateFunctionArtifact(destination);
  }
  const config = JSON.parse(await readFile(path.join(root, "cloudbaserc.json"), "utf8"));
  await writeFile(
    path.join(root, "dist/cloudbaserc.json"),
    JSON.stringify(
      {
        ...config,
        functionRoot: "cloudfunctions",
        functions: config.functions.filter((entry) => functions.includes(entry.name)),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `built and isolated-validated ${functions.length} deployment packages in dist/cloudfunctions`,
  );
} catch (error) {
  // A failed build must never leave a previous/partial package looking releasable.
  await rm(artifactRoot, { recursive: true, force: true });
  await rm(path.join(root, "dist/cloudbaserc.json"), { force: true });
  throw error;
}
