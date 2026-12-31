export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  }
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "string") {
    if (value.length > 262144) throw new Error("invalid_sql_param:too_long");
    return `'${escapeMysqlString(value)}'`;
  }
  throw new Error("invalid_sql_param:type");
}

function escapeMysqlString(value: string): string {
  let escaped = "";
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    const code = value.charCodeAt(i);
    if (char === "\\") escaped += "\\\\";
    else if (code === 0) escaped += "\\0";
    else if (char === "\n") escaped += "\\n";
    else if (char === "\r") escaped += "\\r";
    else if (char === "'") escaped += "\\'";
    else if (char === '"') escaped += '\\"';
    else if (code === 26) escaped += "\\Z";
    else escaped += char;
  }
  return escaped;
}

export function bindParams(sql: string, params: unknown[]): string {
  let index = 0;
  const bound = sql.replace(/\?/g, () => {
    const value = params[index];
    index += 1;
    return sqlLiteral(value);
  });
  if (index !== params.length) throw new Error("invalid_sql_param:count");
  return bound;
}
