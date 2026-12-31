import { randomBytes } from "node:crypto";

export interface MysqlTestConfig {
  host: string;
  port: number;
  user: string;
  password: string;
}

type TestEnvironment = Record<string, string | undefined>;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export function parseMysqlTestConfig(env: TestEnvironment = process.env): MysqlTestConfig {
  const host = env.DORMDEAL_MYSQL_HOST ?? "127.0.0.1";
  if (
    !LOOPBACK_HOSTS.has(host.toLowerCase()) &&
    env.DORMDEAL_MYSQL_ALLOW_REMOTE_TEST_HOST !== "1"
  ) {
    throw new Error(
      `Refusing non-loopback MySQL host ${host}. Set DORMDEAL_MYSQL_ALLOW_REMOTE_TEST_HOST=1 only for an isolated CI service.`,
    );
  }

  const port = Number(env.DORMDEAL_MYSQL_PORT ?? 33067);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid DORMDEAL_MYSQL_PORT: ${env.DORMDEAL_MYSQL_PORT ?? ""}`);
  }

  return {
    host,
    port,
    user: env.DORMDEAL_MYSQL_USER ?? "root",
    password: env.DORMDEAL_MYSQL_PASSWORD ?? "dormdeal_test",
  };
}

export function createMysqlTestDatabaseName(
  pid = process.pid,
  now = Date.now(),
  suffix = randomBytes(3).toString("hex"),
): string {
  const databaseName = `dormdeal_test_${pid}_${now}_${suffix}`.toLowerCase();
  if (!/^dormdeal_test_[a-z0-9_]+$/.test(databaseName)) {
    throw new Error("Generated an unsafe MySQL test database name");
  }
  return databaseName;
}
