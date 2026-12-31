import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { packageFunctionDependencies } from "../../scripts/package-function-dependencies.mjs";
import { validateFunctionArtifact } from "../../scripts/validate-function-artifact.mjs";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function fixture() {
  const directory = await mkdtemp(path.join(tmpdir(), "dormdeal-artifact-test-"));
  directories.push(directory);
  await writeFile(
    path.join(directory, "package.json"),
    JSON.stringify({
      name: "fixture",
      main: "index.js",
      dependencies: { "wx-server-sdk": "1.0.0", "@cloudbase/node-sdk": "1.0.0" },
    }),
  );
  await writeFile(
    path.join(directory, "index.js"),
    "require('wx-server-sdk'); exports.main = async () => ({});",
  );
  for (const dependency of ["wx-server-sdk", "@cloudbase/node-sdk"]) {
    const target = path.join(directory, "node_modules", dependency);
    await mkdir(target, { recursive: true });
    await writeFile(path.join(target, "index.js"), "module.exports = {};");
  }
  return directory;
}

describe("deployment artifact isolation", () => {
  it("accepts a self-contained production package without invoking its handler", async () => {
    const directory = await fixture();
    await writeFile(
      path.join(directory, "index.js"),
      "exports.main = () => { throw new Error('must not invoke cloud action'); };",
    );
    await expect(validateFunctionArtifact(directory)).resolves.toBeUndefined();
  });

  it("rejects the missing wx-server-sdk regression even with a declared dependency", async () => {
    const directory = await fixture();
    await rm(path.join(directory, "node_modules/wx-server-sdk"), { recursive: true });
    await expect(validateFunctionArtifact(directory)).rejects.toThrow("wx-server-sdk");
  });

  it("rejects a missing transitive dependency", async () => {
    const directory = await fixture();
    await writeFile(
      path.join(directory, "node_modules/wx-server-sdk/index.js"),
      "require('missing-sdk-transitive-dependency');",
    );
    await expect(validateFunctionArtifact(directory)).rejects.toThrow(
      "missing-sdk-transitive-dependency",
    );
  });

  it("rejects a handler that does not export main", async () => {
    const directory = await fixture();
    await writeFile(path.join(directory, "index.js"), "module.exports = {};");
    await expect(validateFunctionArtifact(directory)).rejects.toThrow("missing index.main handler");
  });

  it("requires SDKs in production rather than development dependencies", async () => {
    const directory = await fixture();
    await writeFile(
      path.join(directory, "package.json"),
      JSON.stringify({ name: "fixture", devDependencies: { "wx-server-sdk": "1.0.0" } }),
    );
    await expect(validateFunctionArtifact(directory)).rejects.toThrow(
      "missing production dependency wx-server-sdk",
    );
  });
});

describe("installed dependency packaging", () => {
  it("preserves conflicting dependency versions and omits development dependencies", async () => {
    const source = await mkdtemp(path.join(tmpdir(), "dormdeal-package-source-"));
    const destination = await mkdtemp(path.join(tmpdir(), "dormdeal-package-result-"));
    directories.push(source, destination);
    async function packageAt(
      directory: string,
      name: string,
      dependencies: Record<string, string>,
      code: string,
    ) {
      await mkdir(directory, { recursive: true });
      await writeFile(
        path.join(directory, "package.json"),
        JSON.stringify({ name, version: "1.0.0", main: "index.js", dependencies }),
      );
      await writeFile(path.join(directory, "index.js"), code);
    }
    await writeFile(
      path.join(source, "package.json"),
      JSON.stringify({
        dependencies: { alpha: "1", beta: "1" },
        devDependencies: { devOnly: "1" },
      }),
    );
    await packageAt(
      path.join(source, "node_modules/alpha"),
      "alpha",
      { shared: "1" },
      "module.exports = require('shared');",
    );
    await packageAt(
      path.join(source, "node_modules/beta"),
      "beta",
      { shared: "2" },
      "module.exports = require('shared');",
    );
    await packageAt(
      path.join(source, "node_modules/shared"),
      "shared",
      {},
      "module.exports = 'one';",
    );
    await packageAt(
      path.join(source, "node_modules/beta/node_modules/shared"),
      "shared",
      {},
      "module.exports = 'two';",
    );
    await packageFunctionDependencies(source, destination);
    await rm(source, { recursive: true });
    const local = createRequire(path.join(destination, "index.js"));
    expect(local("alpha")).toBe("one");
    expect(local("beta")).toBe("two");
    expect(() => local.resolve("devOnly")).toThrow();
  });

  it("preserves circular dependencies without creating symlinks", async () => {
    const source = await mkdtemp(path.join(tmpdir(), "dormdeal-cycle-source-"));
    const destination = await mkdtemp(path.join(tmpdir(), "dormdeal-cycle-result-"));
    directories.push(source, destination);
    await writeFile(
      path.join(source, "package.json"),
      JSON.stringify({ dependencies: { alpha: "1" } }),
    );
    for (const [name, other] of [
      ["alpha", "beta"],
      ["beta", "alpha"],
    ]) {
      const target = path.join(source, "node_modules", name);
      await mkdir(target, { recursive: true });
      await writeFile(
        path.join(target, "package.json"),
        JSON.stringify({
          name,
          version: "1.0.0",
          main: "index.js",
          dependencies: { [other]: "1" },
        }),
      );
      await writeFile(
        path.join(target, "index.js"),
        `exports.name = '${name}'; exports.other = require('${other}').name;`,
      );
    }
    await packageFunctionDependencies(source, destination);
    await rm(source, { recursive: true });
    const local = createRequire(path.join(destination, "index.js"));
    expect(local("alpha")).toEqual({ name: "alpha", other: "beta" });
    expect(local("beta")).toEqual({ name: "beta", other: "alpha" });
    expect((await lstat(path.join(destination, "node_modules/alpha"))).isSymbolicLink()).toBe(
      false,
    );
  });

  it("fails closed for a missing required production dependency", async () => {
    const directory = await fixture();
    await writeFile(
      path.join(directory, "package.json"),
      JSON.stringify({ dependencies: { "dormdeal-missing-required-package": "1.0.0" } }),
    );
    await expect(
      packageFunctionDependencies(directory, path.join(directory, "result")),
    ).rejects.toThrow("dormdeal-missing-required-package");
  });
});
