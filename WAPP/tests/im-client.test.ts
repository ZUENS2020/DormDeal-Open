import { describe, expect, it } from "vitest";
import {
  bubbleFromChatMessage,
  clipGroupName,
  contextIdFromCustom,
  contextPayload,
  groupConversationId,
  isGroupAlreadyThere,
  mapTimMessage,
  mergeBubbles,
  previewFromConversation,
} from "../services/im-map";

const CONTEXT = "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const BUYER = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW";
const SELLER = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const MSG = "msg_01ARZ3NDEKTSV4RRFFQ69G5FAV";

describe("IM mapping", () => {
  it("keeps work-group conversation IDs listing-scoped", () => {
    expect(groupConversationId(CONTEXT)).toBe(`GROUP${CONTEXT}`);
    expect(clipGroupName("高等数学同济第七版课后习题")).toBe("高等数学同济第七版课");
    expect(clipGroupName("")).toBe("会话");
  });

  it("maps BFF-backed TIM pushes by messageId in custom data", () => {
    const mine = mapTimMessage(
      {
        ID: "144115-1",
        type: "TIMTextElem",
        from: BUYER,
        time: 1_700_000_000,
        payload: { text: "[图片]" },
        cloudCustomData: JSON.stringify({
          contextId: CONTEXT,
          messageId: MSG,
          kind: "image",
          body: "",
          mediaPath: `chat/${CONTEXT}/cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAV.jpg`,
        }),
      },
      BUYER,
      CONTEXT,
    );
    expect(mine).toMatchObject({
      messageId: MSG,
      mine: true,
      kind: "image",
      mediaPath: `chat/${CONTEXT}/cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAV.jpg`,
    });
    expect(
      mapTimMessage(
        {
          ID: "144115-2",
          type: "TIMTextElem",
          from: SELLER,
          time: 1_700_000_001,
          payload: { text: "别的帖" },
          cloudCustomData: contextPayload("imc_01ARZ3NDEKTSV4RRFFQ69G5FAW"),
        },
        BUYER,
        CONTEXT,
      ),
    ).toBeNull();
  });

  it("merges bubbles by durable messageId and maps BFF views", () => {
    const first = bubbleFromChatMessage({
      messageId: MSG,
      contextId: CONTEXT,
      clientMessageId: "cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      senderId: BUYER,
      mine: true,
      kind: "text",
      body: "还在吗",
      mediaPath: null,
      mediaName: null,
      mediaBytes: null,
      mime: null,
      createdAt: 100,
    });
    const updated = { ...first, mediaUrl: "https://example.com/a.jpg" };
    expect(mergeBubbles([first], [updated])[0]?.mediaUrl).toBe("https://example.com/a.jpg");
    expect(contextIdFromCustom(contextPayload(CONTEXT))).toBe(CONTEXT);
    expect(
      previewFromConversation(
        {
          conversationID: `GROUP${CONTEXT}`,
          lastMessage: { lastTime: 100, payload: { text: "当面交易" }, cloudCustomData: contextPayload(CONTEXT) },
        },
        CONTEXT,
      ),
    ).toEqual({ lastBody: "当面交易", lastAt: 100000 });
    expect(isGroupAlreadyThere({ code: 10021 })).toBe(true);
    expect(isGroupAlreadyThere({ code: 10010 })).toBe(false);
  });
});
