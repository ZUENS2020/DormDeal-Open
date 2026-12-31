import { describe, expect, it } from "vitest";

import {
  DEFAULT_APP_SETTINGS,
  defaultAppSettings,
  parseAppSettings,
  parseCategoryWrites,
  parseSettingsWrite,
  settingsToLimits,
} from "./app-settings.js";

describe("app settings", () => {
  it("merges env defaults for campus enforcement and model", () => {
    const settings = defaultAppSettings({ enforceCampus: false, moderationModel: "hy3" });
    expect(settings.policy.enforceCampus).toBe(false);
    expect(settings.ai.moderationModel).toBe("hy3");
  });

  it("clamps limits and rejects invalid writes", () => {
    const parsed = parseAppSettings({
      limits: { maxListingMedia: 99, maxUploadMb: 0, draftTtlDays: "7" },
      ai: { moderationMaxImages: 2 },
    });
    expect(parsed.limits.maxListingMedia).toBe(12);
    expect(parsed.limits.maxUploadMb).toBe(1);
    expect(parsed.limits.draftTtlDays).toBe(7);
    expect(parsed.ai.moderationMaxImages).toBe(2);

    expect(parseSettingsWrite({ settings: { ai: { moderationModel: "bad model" } } })).toBeNull();
    expect(parseSettingsWrite({ settings: { ai: { moderationPrompt: "too-short" } } })).toBeNull();
    expect(parseSettingsWrite({ settings: { ai: { embeddingModel: "Qwen Embedding" } } })).toBeNull();
    expect(parseSettingsWrite({ settings: DEFAULT_APP_SETTINGS })?.ai.moderationModel).toBe("glm-5.3-flashx");
    expect(parseAppSettings({}).ai.embeddingModel).toBe("kinfra-vl-embedding-8b");
    expect(parseAppSettings({}).ai.embeddingDimension).toBe(4096);
    expect(
      parseAppSettings({ ai: { embeddingModel: "qwen3.7-text-embedding", embeddingDimension: 1024 } }).ai,
    ).toMatchObject({ embeddingModel: "kinfra-vl-embedding-8b", embeddingDimension: 4096 });
  });

  it("parses internal category writes and converts limits", () => {
    const categories = parseCategoryWrites({
      categories: [{ id: "cat_digital", code: "digital", name: "数码设备", status: "disabled", sortOrder: 3 }],
    });
    expect(categories).toEqual([
      { id: "cat_digital", code: "digital", name: "数码设备", status: "disabled", sortOrder: 3 },
    ]);
    expect(parseCategoryWrites({ categories: [{ id: "nope", code: "x", name: "x", status: "active", sortOrder: 1 }] })).toBeNull();
    expect(settingsToLimits(DEFAULT_APP_SETTINGS).maxUploadBytes).toBe(10 * 1024 * 1024);
  });
});
