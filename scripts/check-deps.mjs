import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const forbidden = {
  "@dormdeal/contracts": ["wx-server-sdk", "@cloudbase/node-sdk", "react", "react-dom"],
  "@dormdeal/domain": ["wx-server-sdk", "@cloudbase/node-sdk", "react", "react-dom"],
  "@dormdeal/shared": ["wx-server-sdk", "@cloudbase/node-sdk", "react", "react-dom"],
};

const packages = [
  ["@dormdeal/contracts", "packages/contracts/package.json"],
  ["@dormdeal/domain", "packages/domain/package.json"],
  ["@dormdeal/shared", "packages/shared/package.json"],
];

let failed = false;

for (const [name, rel] of packages) {
  const pkg = JSON.parse(await readFile(path.join(root, rel), "utf8"));
  const deps = {
    ...pkg.dependencies,
    ...pkg.peerDependencies,
  };
  for (const bad of forbidden[name]) {
    if (deps[bad]) {
      console.error(`${name} must not depend on ${bad}`);
      failed = true;
    }
  }
}

const domain = JSON.parse(
  await readFile(path.join(root, "packages/domain/package.json"), "utf8"),
);
if (domain.dependencies?.["@dormdeal/shared"]) {
  // shared → domain is forbidden; domain → shared is allowed
}

const shared = JSON.parse(
  await readFile(path.join(root, "packages/shared/package.json"), "utf8"),
);
if (shared.dependencies?.["@dormdeal/domain"]) {
  console.error("@dormdeal/shared must not depend on @dormdeal/domain");
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log("dependency direction ok");
