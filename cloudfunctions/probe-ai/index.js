const tcb = require("@cloudbase/node-sdk");

const ENV_ID = "dormdeal-example-env";
const MODEL_ID = "hy3";

exports.main = async () => {
  const started = Date.now();

  try {
    const app = tcb.init({ env: ENV_ID });
    const model = app.ai().createModel("cloudbase");
    const result = await model.generateText({
      model: MODEL_ID,
      messages: [{ role: "user", content: "只回复一个字：好" }],
    });

    const usage = result && result.usage ? result.usage : {};
    const text = typeof result.text === "string" ? result.text : "";

    return {
      code: 0,
      message: "ok",
      data: {
        model: MODEL_ID,
        group: "cloudbase",
        latencyMs: Date.now() - started,
        textPrefix: text.slice(0, 32),
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
      },
    };
  } catch (error) {
    return {
      code: -1,
      message: error instanceof Error ? error.message : "probe_ai_failed",
      data: {
        model: MODEL_ID,
        latencyMs: Date.now() - started,
      },
    };
  }
};
