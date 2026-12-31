import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("listing-row UI", () => {
  it("formats price and opens with cardId", async () => {
    type RowContext = {
      data: {
        cardId: string;
        price: unknown;
        displayPrice: string;
      };
      setData: (value: Partial<RowContext["data"]>) => void;
      triggerEvent: (name: string, detail: { id: string }) => void;
      syncPrice: (value: unknown) => void;
    };
    type Definition = {
      methods: {
        syncPrice(this: RowContext, value: unknown): void;
        onOpen(this: RowContext): void;
      };
      lifetimes: { attached(this: RowContext): void };
      observers: { price(this: RowContext, value: unknown): void };
    };

    let component!: Definition;
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../components/listing-row/index");

    const triggerEvent = vi.fn();
    const context: RowContext = {
      data: { cardId: "lst_1", price: { value: "15.00" }, displayPrice: "" },
      setData(value) {
        Object.assign(this.data, value);
      },
      triggerEvent,
      syncPrice(value) {
        component.methods.syncPrice.call(this, value);
      },
    };

    component.methods.syncPrice.call(context, { value: "15.00" });
    expect(context.data.displayPrice).toBe("15");

    component.methods.onOpen.call(context);
    expect(triggerEvent).toHaveBeenCalledExactlyOnceWith("open", { id: "lst_1" });

    context.data.cardId = "";
    component.methods.onOpen.call(context);
    expect(triggerEvent).toHaveBeenCalledTimes(1);
  });

  it("declares embedded property for parent card chrome", async () => {
    type Definition = {
      properties: { embedded: { type: BooleanConstructor; value: boolean } };
    };
    let component!: Definition;
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../components/listing-row/index");
    expect(component.properties.embedded.value).toBe(false);
  });

  it("emits hide from an independent hot area and locks while pending", async () => {
    type HideContext = {
      data: { cardId: string; hiding: boolean };
      triggerEvent: (name: string, detail: { id: string }) => void;
    };
    type Definition = {
      methods: { onHide(this: HideContext): void };
    };
    let component!: Definition;
    vi.stubGlobal("Component", (definition: Definition) => {
      component = definition;
    });
    await import("../components/listing-row/index");
    const triggerEvent = vi.fn();
    const context: HideContext = {
      data: { cardId: "lst_1", hiding: false },
      triggerEvent,
    };
    component.methods.onHide.call(context);
    expect(triggerEvent).toHaveBeenCalledWith("hide", { id: "lst_1" });
    context.data.hiding = true;
    component.methods.onHide.call(context);
    expect(triggerEvent).toHaveBeenCalledTimes(1);
  });
});
