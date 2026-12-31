import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  request: vi.fn(),
  wait: vi.fn(),
  subscribe: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("../services/runtime", () => ({ api: { request: mocks.request }, session: {} }));
vi.mock("../utils/wait-session", () => ({ waitForSessionReady: mocks.wait }));
type PageDefinition = {
  data: Record<string, unknown>;
  setData(patch: Record<string, unknown>): void;
  onLoad(): void;
  load(): Promise<void>;
  onSubscribe(e: { currentTarget: { dataset: { kind: string } } }): Promise<void>;
  onDisable(e: { currentTarget: { dataset: { kind: string } } }): Promise<void>;
};
let page: PageDefinition;
const event = { currentTarget: { dataset: { kind: "message" } } };
const state = (status = "unknown") => ({
  configured: true,
  items: [{ kind: "message", templateId: "configured-template", status, updatedAt: null }],
});
beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.wait.mockResolvedValue("ready");
  mocks.request.mockResolvedValue(state());
  vi.stubGlobal("wx", { requestSubscribeMessage: mocks.subscribe, showToast: mocks.toast });
  vi.stubGlobal("Page", (definition: PageDefinition) => {
    page = definition;
    page.data = structuredClone(definition.data);
    page.setData = (patch) => Object.assign(page.data, patch);
  });
  await import("../pages/notification-settings/index");
});
afterEach(() => vi.unstubAllGlobals());
describe("subscription user consent", () => {
  it("loads settings without opening a WeChat consent prompt", async () => {
    page.onLoad();
    await vi.waitFor(() => expect(page.data.loading).toBe(false));
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });
  it("opens the configured template from a tap and persists the actual rejection", async () => {
    await page.load();
    mocks.subscribe.mockResolvedValue({ "configured-template": "reject" });
    mocks.request.mockResolvedValue(state("reject"));
    await page.onSubscribe(event);
    expect(mocks.subscribe).toHaveBeenCalledWith({ tmplIds: ["configured-template"] });
    expect(mocks.request).toHaveBeenLastCalledWith(
      "subscription.update",
      { kind: "message", templateId: "configured-template", status: "reject" },
      expect.any(Object),
    );
    expect(page.data.busy).toBe(false);
  });
  it("does not report authorization when the platform dialog fails", async () => {
    await page.load();
    mocks.request.mockClear();
    mocks.subscribe.mockRejectedValue(new Error("denied"));
    await page.onSubscribe(event);
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(page.data.busy).toBe(false);
  });
  it("disables notifications without reopening platform consent", async () => {
    await page.load();
    mocks.request.mockResolvedValue(state("disabled"));
    await page.onDisable(event);
    expect(mocks.subscribe).not.toHaveBeenCalled();
    expect(mocks.request).toHaveBeenLastCalledWith(
      "subscription.update",
      { kind: "message", templateId: "configured-template", status: "disabled" },
      expect.any(Object),
    );
  });
});
