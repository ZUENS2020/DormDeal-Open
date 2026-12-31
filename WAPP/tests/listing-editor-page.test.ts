import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listMine: vi.fn(),
  loadDraft: vi.fn(),
  saveDraft: vi.fn(),
  publishDraft: vi.fn(),
  localClear: vi.fn(),
  localRead: vi.fn(() => null),
  localWrite: vi.fn(),
  requestListingAiExtraction: vi.fn(),
  getAiExtractionJob: vi.fn(),
  recordAiExtractionAdoption: vi.fn(),
  sessionGetState: vi.fn(() => ({ profile: { featureFlags: { aiExtract: true } } })),
  getSchoolCatalog: vi.fn(() => ({
    campuses: [
      { id: "cmp_s", code: "south", name: "南校区" },
      { id: "cmp_n", code: "north", name: "北校区" },
    ],
    places: [],
  })),
  prefRead: vi.fn(() => ({ campusId: "cmp_s" })),
  savedList: vi.fn(() => []),
  savedSave: vi.fn(() => []),
}));

vi.mock("../services/listing-gateway", () => ({
  listMine: mocks.listMine,
  loadDraft: mocks.loadDraft,
  saveDraft: mocks.saveDraft,
  publishDraft: mocks.publishDraft,
  localDraftStore: {
    clear: mocks.localClear,
    read: mocks.localRead,
    write: mocks.localWrite,
  },
  isOpenDraftStatus: (status: string) =>
    status === "draft" || status === "needs_edit" || status === "awaiting_confirmation" || status === "ai_processing",
}));

vi.mock("../services/ai-extraction-gateway", async () => {
  const actual = await vi.importActual<typeof import("../services/ai-extraction-gateway")>(
    "../services/ai-extraction-gateway",
  );
  return {
    ...actual,
    requestListingAiExtraction: mocks.requestListingAiExtraction,
    getAiExtractionJob: mocks.getAiExtractionJob,
    recordAiExtractionAdoption: mocks.recordAiExtractionAdoption,
  };
});

vi.mock("../services/runtime", () => ({
  session: { getState: mocks.sessionGetState },
  api: { request: vi.fn() },
}));

vi.mock("../services/catalog", () => ({
  getSchoolCatalog: mocks.getSchoolCatalog,
}));

vi.mock("../stores/school-pref", () => ({
  createSchoolPrefStore: () => ({ read: mocks.prefRead }),
}));

vi.mock("../stores/saved-places", () => ({
  createSavedPlaceStore: () => ({
    list: mocks.savedList,
    save: mocks.savedSave,
  }),
}));

vi.mock("../services/cloud-file", () => ({
  displayUrlFor: (path: string) => path,
  resolveTempFileUrlMap: async () => new Map(),
}));

vi.mock("../services/media-gateway", () => ({
  uploadDraftImage: vi.fn(),
}));

vi.mock("../stores/plaza", () => ({
  createPlazaStore: () => ({ write: vi.fn() }),
}));

type PageDefinition = {
  data: Record<string, unknown>;
  onLoad: (options: Record<string, string | undefined>) => void;
  onNext: () => void;
  onPickNewDraft: () => void;
  onApplyAiSuggestions: () => Promise<void>;
  onPublish: () => Promise<void>;
  setData: (value: Record<string, unknown>) => void;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  Object.values(mocks).forEach((fn) => {
    if (typeof fn === "function" && "mockReset" in fn) fn.mockReset();
  });
  mocks.sessionGetState.mockReturnValue({ profile: { featureFlags: { aiExtract: true } } });
  mocks.getSchoolCatalog.mockReturnValue({
    campuses: [
      { id: "cmp_s", code: "south", name: "南校区" },
      { id: "cmp_n", code: "north", name: "北校区" },
    ],
    places: [],
  });
  mocks.prefRead.mockReturnValue({ campusId: "cmp_s" });
  mocks.savedList.mockReturnValue([]);
  mocks.localRead.mockReturnValue(null);
});

async function loadPage(): Promise<PageDefinition> {
  let page!: PageDefinition;
  vi.stubGlobal("Page", (definition: PageDefinition) => {
    page = {
      ...definition,
      setData(value) {
        Object.assign(this.data, value);
      },
    };
    // Bind page methods to the page instance so `this.data` works.
    for (const [key, value] of Object.entries(definition)) {
      if (typeof value === "function") {
        (page as Record<string, unknown>)[key] = value.bind(page);
      }
    }
  });
  vi.stubGlobal("wx", {
    showToast: vi.fn(),
    switchTab: vi.fn(),
    chooseMedia: vi.fn(),
    compressImage: vi.fn(),
    getFileSystemManager: () => ({ getFileInfo: vi.fn() }),
    cloud: {},
  });
  await import("../pages/listing-editor/index");
  return page;
}

describe("listing-editor page UI", () => {
  beforeEach(() => {
    mocks.listMine.mockResolvedValue({ bucket: "drafts", items: [], counts: { selling: 0, drafts: 0, ended: 0 } });
  });

  it("starts a fresh compose form when opened without listingId", async () => {
    const page = await loadPage();
    page.onLoad({});
    expect(mocks.localClear).toHaveBeenCalled();
    expect(page.data.phase).toBe("compose");
    expect(page.data.listingId).toBe("");
    expect(page.data.selectedDraftId).toBe("");
    expect(page.data.aiExtractEnabled).toBe(true);
  });

  it("blocks next when media/title/price gates fail", async () => {
    const page = await loadPage();
    page.onLoad({});
    page.onNext();
    expect(page.data.mediaError).toContain("照片");
    expect(page.data.titleError).toContain("标题");
    expect(page.data.priceError).toContain("价格");
    expect(page.data.phase).toBe("compose");
  });

  it("advances to review when compose fields are valid", async () => {
    const page = await loadPage();
    page.onLoad({});
    page.setData({
      title: "台灯",
      price: "25",
      media: [{ mediaId: "med_01HZXK5R8N2M3P4Q5R6S7T8U9V", path: "a", progress: 100, status: "uploaded" }],
    });
    page.onNext();
    expect(page.data.phase).toBe("review");
    expect(page.data.mediaError).toBe("");
    expect(page.data.titleError).toBe("");
  });

  it("resets to a blank draft when picking new draft", async () => {
    const page = await loadPage();
    page.onLoad({});
    page.setData({
      title: "旧稿",
      listingId: "lst_old",
      selectedDraftId: "lst_old",
      draftPicks: [{ listingId: "lst_old", title: "旧稿", price: "1", statusLabel: "草稿" }],
    });
    page.onPickNewDraft();
    expect(mocks.localClear).toHaveBeenCalled();
    expect(page.data.title).toBe("");
    expect(page.data.listingId).toBe("");
    expect(page.data.selectedDraftId).toBe("");
    expect(page.data.draftPicks).toHaveLength(1);
  });

  it("applies AI suggestions into editor fields including category", async () => {
    mocks.getAiExtractionJob.mockResolvedValue({
      jobId: "aijob_1",
      listingId: "lst_1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      result: {
        schemaVersion: 1,
        title: { value: "九成新台灯", confidence: 0.9, evidence: [] },
        description: { value: "自用", confidence: 0.8, evidence: [] },
        price: { value: 30, confidence: 0.7, evidence: [] },
        itemCondition: { value: "九成新", confidence: 0.8, evidence: [] },
        categorySuggestion: { value: "日用", confidence: 0.7, evidence: [] },
        attributes: [],
        warnings: [],
      },
    });
    mocks.recordAiExtractionAdoption.mockResolvedValue(undefined);

    const page = await loadPage();
    page.onLoad({});
    page.setData({ aiJobId: "aijob_1" });
    await page.onApplyAiSuggestions();

    expect(mocks.recordAiExtractionAdoption).toHaveBeenCalledWith(
      "aijob_1",
      ["title", "description", "price", "itemCondition", "categorySuggestion"],
    );
    expect(page.data.title).toBe("九成新台灯");
    expect(page.data.price).toBe("30");
    expect(page.data.condition).toBe("九成新");
    expect(page.data.category).toBe("日用");
    expect(page.data.aiSuggestionReady).toBe(false);
  });

  it("still opens compose when catalog/storage throws", async () => {
    mocks.getSchoolCatalog.mockImplementationOnce(() => {
      throw new Error("catalog boom");
    });
    const page = await loadPage();
    page.onLoad({});
    expect(page.data.phase).toBe("compose");
    expect(page.data.publishError).toContain("初始化失败");
  });

  it("keeps publish blocked until compose gates pass", async () => {
    const page = await loadPage();
    page.onLoad({});
    await page.onPublish();
    expect(mocks.publishDraft).not.toHaveBeenCalled();
    expect(page.data.phase).toBe("review");
    expect(page.data.mediaError).toContain("照片");
  });
});
