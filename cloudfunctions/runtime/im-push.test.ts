import { describe, expect, it } from "vitest";

import { pushChatMessageToTim } from "./im-push.js";

describe("im-push", () => {
  it("skips when IM credentials are absent", async () => {
    const skipped = await pushChatMessageToTim(
      {
        messageId: "msg_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        contextId: "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        senderId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        peerUserId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW",
        kind: "text",
        body: "还在吗",
      },
      {},
    );
    expect(skipped).toBe("skipped");
  });

  it("fails closed on malformed payload even with dummy keys", async () => {
    const failed = await pushChatMessageToTim({ nope: true }, {
      IM_SDK_APP_ID: "1",
      IM_SECRET_KEY: "secret",
    });
    expect(failed).toBe("failed");
  });
});
