import { cp, mkdir, readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

async function resolvePackage(name, from) {
  const local = createRequire(path.join(from, "package.json"));
  // Resolving manifests directly also supports packages without an executable entry.
  let location;
  try {
    location = local.resolve(`${name}/package.json`);
  } catch {
    location = local.resolve(name);
  }
  let directory = path.dirname(await realpath(location));
  while (directory !== path.dirname(directory)) {
    try {
      const manifest = JSON.parse(await readFile(path.join(directory, "package.json"), "utf8"));
      if (manifest.name === name) return { directory, manifest };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    directory = path.dirname(directory);
  }
  throw new Error(`Cannot locate installed package ${name} from ${from}`);
}

// Materialize the installed production graph without registry access or scripts.
// Hoist one installed version per name, nesting conflicts where Node would
// otherwise resolve the wrong version. This also preserves circular dependencies.
export async function packageFunctionDependencies(source, destination) {
  const manifest = JSON.parse(await readFile(path.join(source, "package.json"), "utf8"));
  const graph = new Map();
  const defaults = new Map();
  const queue = [{ directory: source, manifest }];
  for (let index = 0; index < queue.length; index++) {
    const owner = queue[index];
    if (graph.has(owner.directory)) continue;
    const dependencies = new Map();
    graph.set(owner.directory, dependencies);
    const names = new Set([
      ...Object.keys(owner.manifest.dependencies ?? {}),
      ...Object.keys(owner.manifest.optionalDependencies ?? {}),
      ...Object.keys(owner.manifest.peerDependencies ?? {}),
    ]);
    for (const name of names) {
      let dependency;
      try {
        dependency = await resolvePackage(name, owner.directory);
      } catch (error) {
        const optional =
          name in (owner.manifest.optionalDependencies ?? {}) ||
          owner.manifest.peerDependenciesMeta?.[name]?.optional;
        if (optional && error.code === "MODULE_NOT_FOUND") continue;
        throw error;
      }
      dependencies.set(name, dependency);
      if (!defaults.has(name)) defaults.set(name, dependency);
      queue.push(dependency);
    }
  }
  async function install(name, dependency, target, scope) {
    const packageTarget = path.join(target, "node_modules", name);
    await mkdir(path.dirname(packageTarget), { recursive: true });
    await cp(dependency.directory, packageTarget, {
      recursive: true,
      dereference: true,
      filter: (entry) => path.basename(entry) !== "node_modules",
    });
    const localScope = new Map(scope);
    localScope.set(name, dependency.directory);
    const nested = [...graph.get(dependency.directory)].filter(
      ([childName, child]) => localScope.get(childName) !== child.directory,
    );
    // Sibling dependencies at this level also shadow ancestors for each child.
    for (const [childName, child] of nested) localScope.set(childName, child.directory);
    for (const [childName, child] of nested) {
      await install(childName, child, packageTarget, localScope);
    }
  }
  await mkdir(path.join(destination, "node_modules"), { recursive: true });
  const rootScope = new Map(
    [...defaults].map(([name, dependency]) => [name, dependency.directory]),
  );
  for (const [name, dependency] of defaults) {
    await install(name, dependency, destination, rootScope);
  }
}
