import { describe, expect, it } from "vitest";

import { mapTimGroupMessages, mergeAdminMessages, textFromTimMsgBody } from "./im-admin.js";

describe("IM admin history mapping", () => {
  it("reads TIM text bodies and drops other conversations", () => {
    expect(
      textFromTimMsgBody([{ MsgType: "TIMTextElem", MsgContent: { Text: "还在吗" } }]),
    ).toBe("还在吗");
    const mapped = mapTimGroupMessages(
      [
        {
          From_Account: "usr_buyer",
          MsgSeq: 3,
          MsgTimeStamp: 1_700_000_000,
          MsgBody: [{ MsgType: "TIMTextElem", MsgContent: { Text: "当面交易" } }],
          CloudCustomData: JSON.stringify({ contextId: "imc_1" }),
        },
        {
          From_Account: "usr_buyer",
          MsgSeq: 4,
          MsgTimeStamp: 1_700_000_001,
          MsgBody: [{ MsgType: "TIMTextElem", MsgContent: { Text: "串台" } }],
          CloudCustomData: JSON.stringify({ contextId: "imc_2" }),
        },
      ],
      "imc_1",
    );
    expect(mapped).toHaveLength(1);
    expect(mapped[0]).toMatchObject({ senderId: "usr_buyer", body: "当面交易", source: "im" });
  });

  it("merges IM and MySQL copies without duplicating the same line", () => {
    const remote = [
      {
        messageId: "im_3_1700000000",
        senderId: "usr_buyer",
        body: "还在吗",
        createdAt: "2023-11-14T22:13:20.000Z",
        source: "im" as const,
      },
    ];
    const local = [
      {
        messageId: "msg_old",
        senderId: "usr_buyer",
        body: "还在吗",
        createdAt: "2023-11-14T22:13:20.400Z",
        source: "mysql" as const,
      },
    ];
    expect(mergeAdminMessages(local, remote)).toHaveLength(1);
  });
});
