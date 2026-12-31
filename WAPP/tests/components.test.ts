import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});
describe("UI interactions", () => {
  it("a pending or loading page state cannot submit another action", async () => {
    type StateDefinition = {
      methods: {
        onAction(this: {
          data: { busy: boolean; state: string };
          triggerEvent: (name: string) => void;
        }): void;
      };
    };
    let component!: StateDefinition;
    vi.stubGlobal("Component", (definition: StateDefinition) => {
      component = definition;
    });
    await import("../components/page-state/index");
    const triggerEvent = vi.fn();
    component.methods.onAction.call({ data: { busy: true, state: "error" }, triggerEvent });
    component.methods.onAction.call({ data: { busy: false, state: "loading" }, triggerEvent });
    expect(triggerEvent).not.toHaveBeenCalled();
    component.methods.onAction.call({ data: { busy: false, state: "error" }, triggerEvent });
    expect(triggerEvent).toHaveBeenCalledExactlyOnceWith("action");
  });
  it("failed navigation keeps the current tab, rejects unknown routes and unlocks retry", async () => {
    type Navigation = { url: string; success: () => void; fail: () => void; complete: () => void };
    type TabContext = {
      data: { value: string };
      setData: (value: Partial<TabContext["data"]>) => void;
    };
    type Definition = {
      methods: { onChange(this: TabContext, event: { detail: { value: string } }): void };
    };
    let component!: Definition;
    let navigation!: Navigation;
    const switchTab = vi.fn((options: Navigation) => {
      navigation = options;
    });
    vi.stubGlobal("wx", { switchTab, showToast: vi.fn() });
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../custom-tab-bar/index");
    const context: TabContext = {
      data: { value: "home" },
      setData(value) {
        Object.assign(this.data, value);
      },
    };
    const change = (value: string) =>
      component.methods.onChange.call(context, { detail: { value } });
    change("invalid");
    change("home");
    expect(switchTab).not.toHaveBeenCalled();
    change("me");
    change("messages");
    expect(switchTab).toHaveBeenCalledTimes(1);
    navigation.fail();
    navigation.complete();
    expect(context.data).toEqual({ value: "home" });
    change("me");
    navigation.success();
    navigation.complete();
    expect(context.data).toEqual({ value: "me" });
  });
  it("opens the publish dial, emits an action, and closes from the mask", async () => {
    type DialContext = {
      data: { open: boolean };
      setData: (value: Partial<DialContext["data"]>) => void;
      triggerEvent: (name: string) => void;
      close: () => void;
    };
    type Definition = {
      methods: {
        onToggle(this: DialContext): void;
        onMask(this: DialContext): void;
        onAction(this: DialContext, event: { currentTarget: { dataset: { kind?: string } } }): void;
        close(this: DialContext): void;
      };
    };
    let component!: Definition;
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../components/fab-dial/index");
    const triggerEvent = vi.fn();
    const context: DialContext = {
      data: { open: false },
      setData(value) {
        Object.assign(this.data, value);
      },
      triggerEvent,
      close() {
        component.methods.close.call(this);
      },
    };
    component.methods.onToggle.call(context);
    expect(context.data.open).toBe(true);
    component.methods.onAction.call(context, { currentTarget: { dataset: { kind: "sell" } } });
    expect(context.data.open).toBe(false);
    expect(triggerEvent).toHaveBeenCalledWith("sell");
    component.methods.onToggle.call(context);
    component.methods.onMask.call(context);
    expect(context.data.open).toBe(false);
    expect(triggerEvent).toHaveBeenCalledWith("close");
  });
  it("formats listing-row price from DECIMAL-like values", async () => {
    type RowContext = {
      data: { price: unknown; displayPrice: string };
      setData: (value: Partial<RowContext["data"]>) => void;
      syncPrice: (value: unknown) => void;
    };
    type Definition = {
      data: { displayPrice: string };
      methods: {
        syncPrice(this: RowContext, value: unknown): void;
        onOpen(this: RowContext): void;
      };
      observers: { price(this: RowContext, value: unknown): void };
    };
    let component!: Definition;
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../components/listing-row/index");
    const context: RowContext = {
      data: { price: { value: "15.00" }, displayPrice: "" },
      setData(value) {
        Object.assign(this.data, value);
      },
      syncPrice(value) {
        component.methods.syncPrice.call(this, value);
      },
    };
    component.observers.price.call(context, context.data.price);
    expect(context.data.displayPrice).toBe("15");
  });
});
