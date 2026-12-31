import { ICONS } from "../../design/icons";
import { getSchoolCatalog, refreshSchoolCatalog } from "../../services/catalog";
import { searchPlaza } from "../../services/plaza-search";
import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { asPriceText } from "../../services/listing-map";
import { session } from "../../services/runtime";
import { createPlazaStore, type Plaza } from "../../stores/plaza";
import { createSearchHistoryStore } from "../../stores/search-history";
import { type PlazaCard, type SchoolCatalogView } from "@dormdeal/contracts";
import type { Campus } from "../../features/demo-flows";

type InputEvent = { detail: { value: string } };
type ChoiceEvent = { currentTarget: { dataset: { value: string } } };

const plazaStore = createPlazaStore(wx);
const historyStore = createSearchHistoryStore(wx);
let unsubscribeSession: (() => void) | undefined;
let queryTimer: ReturnType<typeof setTimeout> | undefined;
let focusTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;

function campusOf(catalog: SchoolCatalogView, name: string): Campus {
  return catalog.campuses.some((item) => item.name === name) ? (name as Campus) : "不限";
}

function decodeQuery(raw: string | undefined) {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

Page({
  data: {
    icons: ICONS,
    entered: false,
    inputFocus: false,
    query: "",
    hasQuery: false,
    plaza: "sell" as Plaza,
    campus: "不限" as Campus,
    campuses: ["不限"] as Campus[],
    history: [] as string[],
    results: [] as Array<PlazaCard & { image: string }>,
    rankingLabel: "向量排序",
    searching: false,
    searchPlaceholder: "搜索在售闲置",
  },
  onLoad(options: Record<string, string | undefined>) {
    const plaza: Plaza =
      options.plaza === "want" || options.plaza === "sell" ? options.plaza : plazaStore.read();
    plazaStore.write(plaza);
    const query = decodeQuery(options.query);
    this.setData({
      plaza,
      query,
      hasQuery: Boolean(query.trim()),
      history: historyStore.read(),
      searchPlaceholder: plaza === "want" ? "搜索求购" : "搜索在售闲置",
      ...this.chrome(getSchoolCatalog()),
    });
    unsubscribeSession = session.subscribe((state) => {
      if (state.status === "ready" && this.data.hasQuery) void this.refresh(this.data.query);
    });
    void refreshSchoolCatalog().then((catalog) => this.setData(this.chrome(catalog)));
    if (query.trim()) void this.refresh(query);
  },
  onReady() {
    this.setData({ entered: true });
    focusTimer = setTimeout(() => this.setData({ inputFocus: true }), 160);
  },
  onUnload() {
    if (queryTimer) clearTimeout(queryTimer);
    if (focusTimer) clearTimeout(focusTimer);
    queryTimer = undefined;
    focusTimer = undefined;
    unsubscribeSession?.();
    unsubscribeSession = undefined;
    searchSeq += 1;
  },
  chrome(catalog: SchoolCatalogView) {
    const campuses = ["不限", ...catalog.campuses.map((item) => item.name)] as Campus[];
    return {
      campuses,
      campus: campuses.includes(this.data.campus) ? this.data.campus : "不限",
    };
  },
  async refresh(rawQuery?: string) {
    const query = (rawQuery ?? this.data.query).trim();
    const seq = ++searchSeq;
    if (!query) {
      this.setData({ results: [], searching: false, hasQuery: false });
      return;
    }
    if (session.getState().status !== "ready") {
      this.setData({ searching: true, hasQuery: true });
      return;
    }
    const catalog = getSchoolCatalog();
    const campus = campusOf(catalog, this.data.campus);
    const resolvedCampusId =
      campus === "不限"
        ? "all"
        : catalog.campuses.find((item) => item.name === campus)?.id || "all";
    this.setData({ searching: true, hasQuery: true });
    try {
      if (query.length >= 2) {
        const history = historyStore.push(query);
        if (seq === searchSeq) this.setData({ history });
      }
      const result = await searchPlaza({
        plaza: this.data.plaza === "want" ? "want" : "sell",
        query,
        campus,
        campusId: resolvedCampusId,
      });
      if (seq !== searchSeq) return;
      const toResults = (images?: Map<string, string>) =>
        result.items.map((item) => ({
          ...item,
          price: asPriceText(item.price),
          image: displayUrlFor(item.coverPath, images),
        }));
      this.setData({
        results: toResults(),
        rankingLabel: result.ranking === "semantic" ? "向量排序" : "最新发布",
        searching: false,
      });
      const images = await resolveTempFileUrlMap(
        result.items.map((item) => item.coverPath),
        wx.cloud,
      );
      if (seq !== searchSeq || !images.size) return;
      this.setData({ results: toResults(images) });
    } catch {
      if (seq === searchSeq) this.setData({ results: [], searching: false });
    }
  },
  onQueryInput(event: InputEvent) {
    const query = event.detail.value;
    this.setData({ query, hasQuery: Boolean(query.trim()) });
    if (queryTimer) clearTimeout(queryTimer);
    queryTimer = setTimeout(() => {
      void this.refresh(query);
    }, 320);
  },
  onConfirm() {
    if (queryTimer) clearTimeout(queryTimer);
    void this.refresh(this.data.query);
  },
  onClear() {
    if (queryTimer) clearTimeout(queryTimer);
    searchSeq += 1;
    this.setData({ query: "", hasQuery: false, results: [], searching: false, inputFocus: true });
  },
  onCancel() {
    wx.navigateBack({
      fail: () => wx.switchTab({ url: "/pages/home/index" }),
    });
  },
  onPlaza(event: WechatMiniprogram.TouchEvent) {
    const plaza = String(event.currentTarget.dataset.plaza || "sell") === "want" ? "want" : "sell";
    if (plaza === this.data.plaza) return;
    plazaStore.write(plaza);
    this.setData({
      plaza,
      searchPlaceholder: plaza === "want" ? "搜索求购" : "搜索在售闲置",
    });
    if (this.data.hasQuery) void this.refresh(this.data.query);
  },
  onCampus(event: ChoiceEvent) {
    const campus = event.currentTarget.dataset.value as Campus;
    if (campus === this.data.campus) return;
    this.setData({ campus });
    if (this.data.hasQuery) void this.refresh(this.data.query);
  },
  onHistory(event: WechatMiniprogram.TouchEvent) {
    const query = String(event.currentTarget.dataset.query || "");
    if (!query) return;
    this.setData({ query, hasQuery: true });
    void this.refresh(query);
  },
  onRemoveHistory(event: WechatMiniprogram.TouchEvent) {
    const query = String(event.currentTarget.dataset.query || "");
    this.setData({ history: historyStore.remove(query) });
  },
  onClearHistory() {
    this.setData({ history: historyStore.clear() });
  },
  onOpenCard(event: { detail?: { id?: string } }) {
    const id = String(event.detail?.id || "");
    if (!id) return;
    const plaza = this.data.plaza === "want" ? "want" : "sell";
    const query = encodeURIComponent(this.data.query.trim());
    wx.navigateTo({
      url: `/pages/listing-detail/index?id=${encodeURIComponent(id)}&plaza=${plaza}&source=search&query=${query}`,
    });
  },
  onCreateWanted() {
    const query = encodeURIComponent(this.data.query);
    wx.navigateTo({ url: `/pages/wanted-editor/index?query=${query}` });
  },
});
