import { describe, expect, it } from "vitest";
import { backAction, measureNavChrome } from "../utils/nav-chrome";

describe("nav chrome", () => {
  it("tucks the header into the capsule row and keeps text off the menu button", () => {
    const chrome = measureNavChrome(
      { statusBarHeight: 47, windowWidth: 390 },
      { top: 51, height: 32, left: 297, width: 87 },
    );
    expect(chrome.statusBarHeight).toBe(47);
    expect(chrome.headerHeight).toBe(40);
    expect(chrome.navBarHeight).toBe(87);
    expect(chrome.navPadRight).toBe(97);
  });

  it("falls back to a compact bar when the menu button is unavailable", () => {
    const chrome = measureNavChrome({ statusBarHeight: 24, windowWidth: 360 }, null);
    expect(chrome.statusBarHeight).toBe(24);
    expect(chrome.headerHeight).toBe(32);
    expect(chrome.navBarHeight).toBe(56);
    expect(chrome.navPadRight).toBe(96);
  });

  it("only shows a back chevron when there is a page to pop", () => {
    expect(backAction(1)).toBe("home");
    expect(backAction(2)).toBe("back");
  });
});
