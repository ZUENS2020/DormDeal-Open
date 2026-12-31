import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import mysql, { type Pool } from "mysql2/promise";

import { createMysqlTestDatabaseName, type MysqlTestConfig } from "./config.js";

interface MigrationConnection {
  query(sql: string): Promise<unknown>;
}

export interface IsolatedMysqlDatabase {
  databaseName: string;
  drop(): Promise<void>;
}

function quoteIdentifier(identifier: string): string {
  if (!/^dormdeal_test_[a-z0-9_]+$/.test(identifier)) {
    throw new Error(`Unsafe MySQL test database identifier: ${identifier}`);
  }
  return `\`${identifier}\``;
}

export async function applyMigrations(
  connection: MigrationConnection,
  migrationDirectory: string,
): Promise<string[]> {
  const filenames = (await readdir(migrationDirectory))
    .filter((filename) => filename.endsWith(".sql"))
    .sort((left, right) => left.localeCompare(right));

  for (const filename of filenames) {
    const sql = await readFile(path.join(migrationDirectory, filename), "utf8");
    try {
      await connection.query(sql);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`Migration ${filename} failed: ${detail}`, { cause: error });
    }
  }

  return filenames;
}

function createServerPool(config: MysqlTestConfig): Pool {
  return mysql.createPool({
    ...config,
    timezone: "Z",
    decimalNumbers: false,
    multipleStatements: true,
    connectionLimit: 2,
  });
}

export async function createIsolatedMysqlDatabase(
  config: MysqlTestConfig,
  migrationDirectory: string,
): Promise<IsolatedMysqlDatabase> {
  const server = createServerPool(config);
  const databaseName = createMysqlTestDatabaseName();
  const identifier = quoteIdentifier(databaseName);

  try {
    await server.query(
      `CREATE DATABASE ${identifier} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    const migrationPool = mysql.createPool({
      ...config,
      database: databaseName,
      timezone: "Z",
      decimalNumbers: false,
      multipleStatements: true,
      connectionLimit: 2,
    });
    try {
      await applyMigrations(migrationPool, migrationDirectory);
    } finally {
      await migrationPool.end();
    }
  } catch (error) {
    await server.query(`DROP DATABASE IF EXISTS ${identifier}`);
    await server.end();
    throw error;
  }

  let dropped = false;
  return {
    databaseName,
    async drop() {
      if (dropped) return;
      dropped = true;
      try {
        await server.query(`DROP DATABASE IF EXISTS ${identifier}`);
      } finally {
        await server.end();
      }
    },
  };
}
