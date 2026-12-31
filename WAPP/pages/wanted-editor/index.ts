import { campusById } from "@dormdeal/contracts";
import { buildWantedDraft, type Campus } from "../../features/demo-flows";
import { ICONS } from "../../design/icons";
import { getSchoolCatalog } from "../../services/catalog";
import { createPlazaStore } from "../../stores/plaza";
import { createSchoolPrefStore } from "../../stores/school-pref";
import { saveWanted, attachWantedMedia } from "../../services/wanted-gateway";
import { uploadWantedImage } from "../../services/media-gateway";
import { session } from "../../services/runtime";
import { newLocalId, type LocalMedia } from "../../stores/listing-draft";
import { createSavedPlaceStore } from "../../stores/saved-places";
import { ApiError } from "../../services/api/errors";

type InputEvent = { detail: { value: string } };
type ChoiceEvent = { currentTarget: { dataset: { value?: string; index?: number; name?: string } } };

const CATEGORY_IDS: Record<string, string> = {
  数码: "cat_digital",
  教材书籍: "cat_books",
  课本: "cat_books",
  日用: "cat_daily",
  生活: "cat_daily",
  服饰: "cat_apparel",
  美妆护理: "cat_beauty",
  其他: "cat_other",
};

const pref = createSchoolPrefStore(wx);
const savedPlaces = createSavedPlaceStore(wx);

function campusCode(campus: Campus): "south" | "north" | null {
  if (campus === "南校区") return "south";
  if (campus === "北校区") return "north";
  return null;
}

function wantedEditorState(catalog = getSchoolCatalog()) {
  return {
    campuses: catalog.campuses.map((item) => item.name) as Campus[],
  };
}

function setNavTitle(_phase?: string, _listed = false) {}

function budgetMessage(budget: string): string {
  if (!budget) return "";
  if (!/^\d+(?:\.\d{1,2})?$/.test(budget) || Number(budget) <= 0) return "最高预算需要是有效金额";
  return "";
}

Page({
  data: {
    icons: ICONS,
    phase: "compose",
    description: "",
    budget: "",
    campus: "南校区" as Campus,
    meetupNote: "",
    savedPlaces: savedPlaces.list("south"),
    title: "",
    category: "其他",
    saving: false,
    listed: false,
    statusText: "",
    feedbackMessage: "",
    media: [] as LocalMedia[],
    campuses: [] as Campus[],
    titleError: "",
    budgetError: "",
    saveError: "",
  },
  onLoad(options: Record<string, string | undefined>) {
    const catalog = getSchoolCatalog();
    const savedPref = pref.read();
    const campusFromPref = campusById(catalog, savedPref.campusId)?.name as Campus | undefined;
    const campus = campusFromPref || "南校区";
    const next: Record<string, unknown> = {
      ...wantedEditorState(catalog),
      campus,
      meetupNote: "",
      savedPlaces: savedPlaces.list(campusCode(campus)),
    };
    if (options.query) {
      try {
        next.description = decodeURIComponent(options.query);
      } catch {
        next.description = options.query;
      }
    }
    this.setData(next);
    setNavTitle("compose");
  },
  onShow() {
    setNavTitle(this.data.phase, this.data.listed);
  },
  onDescriptionInput(event: InputEvent) {
    this.setData({ description: event.detail.value });
  },
  onBudgetInput(event: InputEvent) {
    this.setData({ budget: event.detail.value, budgetError: "" });
  },
  onTitleInput(event: InputEvent) {
    this.setData({ title: event.detail.value, titleError: "" });
  },
  onCampus(event: ChoiceEvent) {
    const campus = String(event.currentTarget.dataset.value || "") as Campus;
    this.setData({ campus, savedPlaces: savedPlaces.list(campusCode(campus)) });
  },
  onMeetupInput(event: InputEvent) {
    this.setData({ meetupNote: event.detail.value });
  },
  onSavePlace() {
    const code = campusCode(this.data.campus);
    const name = this.data.meetupNote.trim();
    if (!code) {
      wx.showToast({ title: "先选校区", icon: "none" });
      return;
    }
    if (!name) {
      wx.showToast({ title: "先填写地址", icon: "none" });
      return;
    }
    this.setData({ savedPlaces: savedPlaces.save(code, name), meetupNote: name });
    wx.showToast({ title: "已保存地址", icon: "none" });
  },
  onPickSaved(event: ChoiceEvent) {
    this.setData({ meetupNote: String(event.currentTarget.dataset.name || "") });
  },
  onChooseMedia() {
    wx.chooseMedia({
      count: 6 - this.data.media.length,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: ({ tempFiles }) => {
        const next = [...this.data.media];
        tempFiles.forEach((file) => {
          next.push({
            mediaId: newLocalId("med"),
            path: file.tempFilePath,
            progress: 100,
            status: "uploaded",
          });
        });
        this.setData({ media: next.slice(0, 6) });
      },
    });
  },
  onRemoveMedia(event: ChoiceEvent) {
    this.setData({
      media: this.data.media.filter((_, index) => index !== Number(event.currentTarget.dataset.index)),
    });
  },
  onNext() {
    const titleError = this.data.title.trim() || this.data.description.trim() ? "" : "先写标题或详情";
    const nextBudgetError = budgetMessage(this.data.budget);
    if (titleError || nextBudgetError) {
      this.setData({ titleError, budgetError: nextBudgetError });
      return;
    }
    const drafted = buildWantedDraft(this.data.description || this.data.title, this.data.budget, this.data.campus);
    this.setData({
      title: this.data.title.trim() || drafted.title,
      category: drafted.category,
      budget: this.data.budget || drafted.budget,
      phase: "review",
      titleError: "",
      budgetError: "",
      saveError: "",
    });
    setNavTitle("review");
  },
  onEdit() {
    this.setData({ phase: "compose" });
    setNavTitle("compose");
  },
  applyInputError(failure: ApiError): Record<string, string> {
    if (failure.field === "maxPrice") return { budgetError: "最高预算需要是有效金额" };
    if (failure.field === "title") return { titleError: "请填写标题" };
    return { saveError: failure.message };
  },
  async onSave() {
    if (this.data.saving) return;
    const titleError = this.data.title.trim() ? "" : "请填写标题";
    const nextBudgetError = budgetMessage(this.data.budget);
    if (titleError || nextBudgetError) {
      this.setData({ titleError, budgetError: nextBudgetError });
      return;
    }
    this.setData({ saving: true, saveError: "", titleError: "", budgetError: "" });
    try {
      const saved = await saveWanted({
        title: this.data.title.trim(),
        description: this.data.description.trim(),
        categoryId: CATEGORY_IDS[this.data.category] || "cat_other",
        maxPrice: this.data.budget || undefined,
        campusCode: campusCode(this.data.campus),
        meetupSpotId: null,
        meetupNote: this.data.meetupNote.trim(),
      });
      const profileId = session.getState().profile?.profileId;
      let photoWarning = "";
      if (profileId && this.data.media.length) {
        try {
          const objectPaths: string[] = [];
          for (const item of this.data.media.slice(0, 6)) {
            const compressed = await new Promise<string>((resolve) => {
              wx.compressImage({
                src: item.path,
                quality: 80,
                success: (result) => resolve(result.tempFilePath),
                fail: () => resolve(item.path),
              });
            });
            objectPaths.push(
              await uploadWantedImage({
                profileId,
                wantedId: saved.wantedId,
                mediaId: item.mediaId,
                filePath: compressed,
                uploader: wx.cloud,
              }),
            );
          }
          await attachWantedMedia({ wantedId: saved.wantedId, objectPaths });
        } catch {
          photoWarning = "求购已发布，参考图这次没传上。";
        }
      }
      const listed = saved.status === "active";
      this.setData({
        phase: "saved",
        listed,
        statusText: listed ? "求购已发布" : "求购已保存",
        feedbackMessage: photoWarning,
        saveError: "",
      });
      setNavTitle("saved", listed);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      if (failure.code === "NETWORK") {
        this.setData({
          phase: "saved",
          listed: false,
          statusText: "求购先留在本机",
          feedbackMessage: "连上网后再发布，才会出现在求购广场。",
          saveError: "",
        });
        setNavTitle("saved", false);
        return;
      }
      this.setData({
        phase: "review",
        ...this.applyInputError(failure),
      });
      setNavTitle("review");
    } finally {
      this.setData({ saving: false });
    }
  },
  onAgain() {
    this.setData({
      phase: "compose",
      description: "",
      budget: "",
      campus: "南校区",
      meetupNote: "",
      savedPlaces: savedPlaces.list("south"),
      title: "",
      category: "其他",
      media: [],
      listed: false,
      statusText: "",
      feedbackMessage: "",
      titleError: "",
      budgetError: "",
      saveError: "",
    });
    setNavTitle("compose");
  },
  onDone() {
    createPlazaStore(wx).write("want");
    wx.switchTab({ url: "/pages/home/index" });
  },
});
