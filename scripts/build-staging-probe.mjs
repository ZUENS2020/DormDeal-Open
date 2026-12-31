import { build } from "esbuild";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destination = path.join(root, "test-results/staging-probe");
await mkdir(path.join(destination, "probe-cloud-sql"), { recursive: true });
for (const file of ["package.json", "node_modules"])
  await cp(
    path.join(root, "dist/cloudfunctions/worker", file),
    path.join(destination, "probe-cloud-sql", file),
    { recursive: true },
  );
await build({
  entryPoints: [path.join(root, "tests/staging/fixture-smoke.ts")],
  bundle: true,
  platform: "node",
  target: "node18",
  format: "cjs",
  outfile: path.join(destination, "probe-cloud-sql/index.js"),
  alias: {
    "@dormdeal/contracts": path.join(root, "packages/contracts/src/index.ts"),
    "@dormdeal/domain": path.join(root, "packages/domain/src/index.ts"),
    "@dormdeal/shared": path.join(root, "packages/shared/src/index.ts"),
  },
  external: ["wx-server-sdk", "@cloudbase/node-sdk"],
});
await writeFile(
  path.join(destination, "cloudbaserc.json"),
  JSON.stringify(
    {
      envId: "dormdeal-example-env",
      functionRoot: ".",
      functions: [
        {
          name: "probe-cloud-sql",
          timeout: 60,
          runtime: "Nodejs18.15",
          handler: "index.main",
          envVariables: { CLOUDBASE_ENV_ID: "dormdeal-example-env" },
        },
      ],
    },
    null,
    2,
  ),
);
console.log(destination);
