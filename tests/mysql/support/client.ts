import mysql, { type Pool, type PoolConnection, type QueryResult } from "mysql2/promise";

import { parseMysqlTestConfig } from "./config.js";

export function createMysqlTestClient(database?: string): Pool {
  const config = parseMysqlTestConfig();
  return mysql.createPool({
    ...config,
    database: database ?? process.env.DORMDEAL_MYSQL_DATABASE ?? "dormdeal_test_seed",
    timezone: "Z",
    decimalNumbers: false,
    connectionLimit: 10,
  });
}

export async function connectMysqlTestClient(database?: string): Promise<Pool> {
  const client = createMysqlTestClient(database);
  try {
    const connection = await client.getConnection();
    connection.release();
    return client;
  } catch (error) {
    await client.end();
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `DOR-43 MySQL test service is unavailable (${detail}). Start Docker Desktop, then run pnpm mysql:up.`,
      { cause: error },
    );
  }
}

type MysqlExecutorTarget = Pick<Pool | PoolConnection, "execute">;

export function createSqlExecutor(target: MysqlExecutorTarget) {
  return async (sql: string, params: unknown[] = []): Promise<QueryResult> => {
    const [result] = await target.execute(sql, params);
    return result;
  };
}

export async function withConnection<T>(
  pool: Pool,
  run: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  const connection = await pool.getConnection();
  try {
    return await run(connection);
  } finally {
    connection.release();
  }
}

export async function withTransaction<T>(
  pool: Pool,
  run: (connection: PoolConnection) => Promise<T>,
): Promise<T> {
  return withConnection(pool, async (connection) => {
    await connection.beginTransaction();
    try {
      const result = await run(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  });
}
