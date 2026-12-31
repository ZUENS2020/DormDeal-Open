import { describe, expect, it } from "vitest";

import {
  createModelModerationAdapter,
  parseModerationModelText,
} from "./moderation.js";

describe("AI moderation parser", () => {
  it("reads fenced JSON from the model", () => {
    const parsed = parseModerationModelText(
      '好的\n```json\n{"result":"blocked","labels":["发票"],"severity":"high","confidence":0.96,"message":"禁止代开发票"}\n```',
    );
    expect(parsed).toMatchObject({
      result: "blocked",
      labels: ["发票"],
      severity: "high",
      message: "禁止代开发票",
    });
  });

  it("rejects malformed model text", () => {
    expect(parseModerationModelText("无法审核")).toBeNull();
    expect(parseModerationModelText('{"result":"maybe"}')).toBeNull();
  });

  it("fails closed when images cannot be sent", async () => {
    const adapter = createModelModerationAdapter({
      complete: async () => {
        throw new Error("should not call");
      },
    });
    await expect(
      adapter.review({ title: "雪碧", description: "未开封", objectPaths: ["a.jpg"], imageUrls: [] }),
    ).resolves.toMatchObject({ result: "manual_review", labels: ["image_unavailable"] });
  });

  it("sends title, description and image URLs to the model", async () => {
    const adapter = createModelModerationAdapter({
      complete: async (input) => {
        expect(input.title).toBe("二手显示器");
        expect(input.imageUrls).toEqual(["https://example.test/a.jpg"]);
        return JSON.stringify({
          result: "passed",
          labels: [],
          severity: "none",
          confidence: 0.8,
          message: null,
        });
      },
    });
    await expect(
      adapter.review({
        title: "二手显示器",
        description: "1080p",
        objectPaths: ["a.jpg"],
        imageUrls: ["https://example.test/a.jpg"],
      }),
    ).resolves.toMatchObject({ result: "passed", provider: "cloudbase-ai" });
  });

  it("keeps truncated model output on parse failure", async () => {
    const adapter = createModelModerationAdapter({
      complete: async () => "not-json-but-long-enough",
    });
    const decision = await adapter.review({
      title: "台灯",
      description: "九成新",
      objectPaths: ["a.jpg"],
      imageUrls: ["https://example.test/a.jpg"],
    });
    expect(decision).toMatchObject({
      result: "manual_review",
      labels: ["ai_parse_failed"],
      modelOutput: "not-json-but-long-enough",
    });
  });

  it("strips think tags before reading JSON", () => {
    const parsed = parseModerationModelText(
      '<think>先想一下</think>\n{"result":"passed","labels":[],"severity":"none","confidence":0.9,"message":null}',
    );
    expect(parsed).toMatchObject({ result: "passed", confidence: 0.9 });
  });

  it("keeps provider error code on AI failure", async () => {
    const adapter = createModelModerationAdapter({
      complete: async () => {
        throw Object.assign(new Error("tokenhub_chat_http_429"), { code: "AI_PROVIDER_FAILED" });
      },
    });
    await expect(
      adapter.review({
        title: "台灯",
        description: "九成新",
        objectPaths: ["a.jpg"],
        imageUrls: ["https://example.test/a.jpg"],
      }),
    ).resolves.toMatchObject({
      result: "manual_review",
      labels: ["ai_unavailable", "AI_PROVIDER_FAILED"],
    });
  });
});
