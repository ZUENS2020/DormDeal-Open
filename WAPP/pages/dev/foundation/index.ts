import { createApiClient } from "../../../services/api/client";
import { toApiError } from "../../../services/api/errors";
import { createMockTransport, type MockScenario } from "../../../mocks/transport";
import { createSessionStore } from "../../../stores/session";

Page({
  data: {
    state: "empty",
    title: "等待验收",
    description: "此页面只在隔离的本地测试工程中注册。",
    requestId: "",
    scenario: "success",
    profileId: "",
  },
  onLoad() {
    void this.run("success");
  },
  onScenario(event: WechatMiniprogram.TouchEvent) {
    void this.run(event.currentTarget.dataset.scenario as MockScenario);
  },
  onRetry() {
    void this.run("success");
  },
  async run(scenario: MockScenario) {
    this.setData({
      scenario,
      state: "loading",
      title: "",
      description: "",
      requestId: "",
      profileId: "",
    });
    const client = createApiClient({
      transport: createMockTransport(scenario),
      timeoutMs: 600,
      maxRetries: 0,
    });
    const store = createSessionStore(() =>
      client.request("session.bootstrap", {}, { decode: (data) => data }),
    );
    await store.refresh();
    const result = store.getState();
    if (result.status === "ready") {
      this.setData({
        state: "empty",
        title: "会话样例已载入",
        description: "仅显示虚构平台用户标识；不保存微信身份信息。",
        profileId: result.profile?.profileId,
      });
    } else {
      const error = toApiError(result.error);
      this.setData({
        state: error.code === "OFFLINE" ? "offline" : "error",
        title: "",
        description: error.message,
        requestId: error.requestId ?? "",
      });
    }
  },
});
