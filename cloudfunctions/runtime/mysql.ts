import tcb from "@cloudbase/node-sdk";

import { requireCloudBaseEnvId } from "./env.js";
import { bindParams } from "./sql-bind.js";

type Models = {
  $runSQL?: (sql: string, params?: Record<string, unknown>) => Promise<unknown>;
  $runSQLRaw?: (sql: string) => Promise<unknown>;
};

type TcbApp = {
  models?: Models;
};

export { bindParams, sqlLiteral } from "./sql-bind.js";

export async function execSql(sql: string, params: unknown[] = []): Promise<unknown> {
  const app = tcb.init({ env: requireCloudBaseEnvId() }) as TcbApp;
  const models = app.models;
  const statement = params.length > 0 ? bindParams(sql, params) : sql;
  if (typeof models?.$runSQLRaw === "function") {
    return models.$runSQLRaw(statement);
  }
  if (typeof models?.$runSQL === "function") {
    return models.$runSQL(statement, {});
  }
  const modelKeys = models ? Object.keys(models).join(",") : "none";
  throw new Error(`mysql_raw_unavailable:${modelKeys}`);
}
