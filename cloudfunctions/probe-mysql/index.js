const tcb = require("@cloudbase/node-sdk");

const ENV_ID = "dormdeal-example-env";

exports.main = async () => {
  const started = Date.now();

  try {
    const app = tcb.init({ env: ENV_ID });
    if (typeof app.mysql !== "function") {
      return {
        code: -1,
        message: "mysql_api_missing",
        data: {
          latencyMs: Date.now() - started,
          appKeys: Object.keys(app).slice(0, 40),
        },
      };
    }

    const mysql = app.mysql();
    const result = await mysql
      .from("probe_identities")
      .select("id")
      .eq("id", "prb_smoke")
      .limit(1);

    const rows = result && result.data ? result.data : result;

    return {
      code: 0,
      message: "ok",
      data: {
        latencyMs: Date.now() - started,
        rowCount: Array.isArray(rows) ? rows.length : 0,
        id: Array.isArray(rows) && rows[0] ? rows[0].id : null,
      },
    };
  } catch (error) {
    return {
      code: -1,
      message: error instanceof Error ? error.message : "probe_mysql_failed",
      data: { latencyMs: Date.now() - started },
    };
  }
};
