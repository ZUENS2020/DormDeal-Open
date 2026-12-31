import path from "node:path";
import { fileURLToPath } from "node:url";

import type { TestProject } from "vitest/node";

import { parseMysqlTestConfig } from "./config.js";
import { createIsolatedMysqlDatabase } from "./database.js";

declare module "vitest" {
  export interface ProvidedContext {
    mysqlDatabase: string;
  }
}

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
  const migrationDirectory = path.join(repositoryRoot, "cloudbase", "mysql");
  const database = await createIsolatedMysqlDatabase(parseMysqlTestConfig(), migrationDirectory);

  project.provide("mysqlDatabase", database.databaseName);
  return async () => database.drop();
}
