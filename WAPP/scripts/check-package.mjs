import assert from "node:assert/strict";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFile(path.join(root, name), "utf8");
const app = JSON.parse(await read("app.json"));
const config = JSON.parse(await read("project.config.json"));
const tabRoutes = ["home", "messages", "me"].map((name) => `pages/${name}/index`);
const secondaryRoutes = [
  "my-listings",
  "my-wanted",
  "favorites",
  "history",
  "recommendation-settings",
  "wanted",
  "publish",
  "search",
  "listing-detail",
  "user-profile",
  "notifications",
  "chat",
  "listing-editor",
  "wanted-editor",
  "report",
  "appeal",
  "deal",
  "notification-settings",
].map((name) => `pages/${name}/index`);
const routes = [...tabRoutes, ...secondaryRoutes];
assert.deepEqual(
  app.pages,
  routes,
  "Production routes must match the approved tab and mock-flow pages",
);
assert.equal(app.tabBar.custom, true);
assert.deepEqual(
  app.tabBar.list.map((tab) => tab.pagePath),
  tabRoutes,
);
for (const folder of ["pages/dev", "tests", "mocks", "scripts", "test-results"]) {
  assert(
    config.packOptions.ignore.some((item) => item.type === "folder" && item.value === folder),
    `${folder} must be excluded from uploads`,
  );
}
assert(!config.cloudfunctionRoot, "CloudBase binding is still pending");
const visited = new Set();

async function resolveSource(name) {
  const candidates = path.posix.extname(name) ? [name] : [`${name}.ts`, `${name}/index.ts`];
  for (const candidate of candidates) {
    try {
      const info = await stat(path.join(root, candidate));
      if (info.isFile()) return candidate;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  assert.fail(`Cannot resolve runtime import: ${name}`);
}

async function inspectComponents(configName) {
  const componentConfig = JSON.parse(await read(configName));
  for (const component of Object.values(componentConfig.usingComponents ?? {})) {
    const base = component.startsWith("/") ? component.slice(1) : `miniprogram_npm/${component}`;
    await stat(path.join(root, `${base}.json`));
  }
}

async function inspectSource(name) {
  name = name.replaceAll("\\", "/");
  if (visited.has(name)) return;
  visited.add(name);
  assert(
    !/^(mocks|tests|scripts|pages\/dev|test-results)\//.test(name),
    `Production imports development code: ${name}`,
  );
  const source = await read(name);
  const imports = ts.preProcessFile(source).importedFiles;
  for (const item of imports) {
    const specifier = item.fileName;
    if (!specifier.startsWith(".")) {
      assert(
        specifier === "@dormdeal/contracts" ||
          specifier === "@tencentcloud/chat" ||
          specifier.startsWith("@tencentcloud/chat/"),
        `Unexpected runtime package: ${specifier}`,
      );
      continue;
    }
    const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(name), specifier));
    assert(!dependency.startsWith("../"), "Runtime import must stay inside WAPP");
    await inspectSource(await resolveSource(dependency));
  }
  if (name === "app.ts") {
    assert(
      !/wx\.cloud\.(callFunction|database)\s*\(/.test(source),
      `Unexpected live CloudBase call: ${name}`,
    );
  } else if (name === "services/runtime.ts") {
    assert(
      !/wx\.cloud\.(init|database)\s*\(/.test(source),
      `Unexpected live CloudBase call: ${name}`,
    );
  } else {
    assert(
      !/wx\.cloud\.(init|callFunction|database)\s*\(/.test(source),
      `Unexpected live CloudBase call: ${name}`,
    );
  }
}
await inspectSource("app.ts");
await inspectSource("custom-tab-bar/index.ts");
await inspectComponents("app.json");
await inspectComponents("custom-tab-bar/index.json");
for (const route of routes) {
  for (const ext of ["ts", "wxml", "wxss", "json"]) await stat(path.join(root, `${route}.${ext}`));
  await inspectSource(`${route}.ts`);
  await inspectComponents(`${route}.json`);
}
for (const dir of await readdir(path.join(root, "components"))) {
  try {
    await stat(path.join(root, `components/${dir}/index.ts`));
  } catch {
    continue;
  }
  await inspectSource(`components/${dir}/index.ts`);
  await inspectComponents(`components/${dir}/index.json`);
}
const pkg = JSON.parse(await read("package.json"));
assert(
  !pkg.dependencies?.["tdesign-miniprogram"],
  "tdesign-miniprogram must not be a runtime dependency",
);
assert(
  !JSON.stringify(app.usingComponents).includes("tdesign"),
  "app.json must not register TDesign components",
);
const iconsSource = await read("design/icons.ts");
const iconNames = [...iconsSource.matchAll(/^\s{2}([a-z]+):\s*"([a-z]+)",?$/gm)];
assert(iconNames.length >= 17, "design/icons.ts must declare the semantic icon set");
for (const [, key, value] of iconNames) {
  assert.equal(key, value, `ICONS.${key} must map to its semantic name`);
  const pathMatch = iconsSource.match(new RegExp(`${key}:\\s*'<[^']+'`));
  assert(pathMatch, `ICON_PATHS.${key} is missing a Lucide path`);
}
await stat(path.join(root, "miniprogram_npm/@tencentcloud/chat/index.js"));
await stat(path.join(root, "miniprogram_npm/@tencentcloud/chat/modules/group-module.js"));
const bundled = await read("miniprogram_npm/@dormdeal/contracts/index.js");
assert(
  !/require\(["'](?:node:|fs|crypto|path)/.test(bundled),
  "Client bundle imports a Node module",
);
for (const file of await readdir(path.join(root, "../packages/contracts/src"))) {
  if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
  const localContract = await read(`node_modules/@dormdeal/contracts/src/${file}`);
  const sharedContract = await readFile(path.join(root, "../packages/contracts/src", file), "utf8");
  assert.equal(
    localContract,
    sharedContract,
    `Contract ${file} is stale; reinstall the local contracts package before building`,
  );
}
console.log(
  `Package checks passed: ${tabRoutes.length} tabs + ${secondaryRoutes.length} secondary pages, ${visited.size} runtime source files; development imports excluded.`,
);
