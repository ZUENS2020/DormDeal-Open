import { MEDIA_ID_PATTERN, campusById } from "@dormdeal/contracts";
import { buildListingDraft, type Campus } from "../../features/demo-flows";
import {
  aiExtractErrorMessage,
  blankFields,
  campusCode,
  campusFromCode,
  categoryIdFromLabel,
  CONDITIONS,
  editorState,
  isPublished,
  mediaGateMessage,
  priceMessage,
  titleMessage,
  toDraftPick,
  type Condition,
  type DraftPick,
} from "../../features/listing-editor/index";
import { ICONS } from "../../design/icons";
import { getSchoolCatalog } from "../../services/catalog";
import { createPlazaStore } from "../../stores/plaza";
import { createSchoolPrefStore } from "../../stores/school-pref";
import { localDraftStore, publishDraft, saveDraft, loadDraft, listMine } from "../../services/listing-gateway";
import { uploadDraftImage } from "../../services/media-gateway";
import { session } from "../../services/runtime";
import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { asServerListingId, newLocalId, type LocalDraft, type LocalMedia } from "../../stores/listing-draft";
import { createSavedPlaceStore } from "../../stores/saved-places";
import { ApiError } from "../../services/api/errors";

type InputEvent = { detail: { value: string } };
type ChoiceEvent = { currentTarget: { dataset: { value?: string; index?: number; name?: string } } };

const pref = createSchoolPrefStore(wx);
const savedPlaces = createSavedPlaceStore(wx);

function setNavTitle(_phase?: string, _status = "") {}

async function loadAiGateway() {
  return import("../../services/ai-extraction-gateway");
}

Page({
  data: {
    icons: ICONS,
    phase: "compose",
    media: [] as LocalMedia[],
    title: "",
    description: "",
    price: "",
    condition: "八成新" as Condition,
    campus: "南校区" as Campus,
    meetupNote: "",
    savedPlaces: [] as ReturnType<typeof savedPlaces.list>,
    category: "其他",
    listingId: "",
    expectedVersion: 1,
    saving: false,
    publishing: false,
    statusText: "",
    listed: false,
    canAppeal: false,
    feedbackMessage: "",
    campuses: [] as Campus[],
    conditions: CONDITIONS,
    mediaError: "",
    priceError: "",
    titleError: "",
    publishError: "",
    aiExtractEnabled: false,
    aiExtracting: false,
    aiJobId: "",
    aiJobStatus: "",
    aiJobError: "",
    aiSuggestionReady: false,
    aiSuggestionLowConfidence: false,
    draftPicks: [] as DraftPick[],
    draftPicksLoading: false,
    selectedDraftId: "",
  },
  onLoad(options: Record<string, string | undefined>) {
    try {
      const catalog = getSchoolCatalog();
      const savedPref = pref.read();
      const campusFromPref = campusById(catalog, savedPref.campusId)?.name as Campus | undefined;
      const campus = campusFromPref || "南校区";
      const listingId = options.listingId || "";
      // Publish entry always starts a new post unless explicitly opening a draft.
      const campuses = (catalog.campuses || []).map((item) => item.name).filter(Boolean) as Campus[];
      const next: Record<string, unknown> = {
        ...editorState(campuses.length ? campuses : (["南校区", "北校区"] as Campus[])),
        ...blankFields(campus, (code) => {
          try {
            return savedPlaces.list(code);
          } catch {
            return [];
          }
        }),
        aiExtractEnabled: session.getState().profile?.featureFlags?.aiExtract === true,
      };
      if (listingId) {
        this.setData({ ...next, selectedDraftId: listingId, listingId });
        setNavTitle("compose");
        void this.restoreRemoteDraft(listingId);
        void this.loadDraftPicks();
        return;
      }
      try {
        localDraftStore.clear();
      } catch {
        /* ignore storage failures — still open a blank editor */
      }
      this.setData(next);
      setNavTitle("compose");
      void this.loadDraftPicks();
    } catch (error) {
      // Never leave callers on a blank page if catalog/session/storage throws.
      const campus = "南校区" as Campus;
      this.setData({
        ...editorState(["南校区", "北校区"]),
        ...blankFields(campus),
        publishError: "页面初始化失败，可返回重试",
      });
      console.error("listing-editor onLoad failed", error);
    }
  },
  async loadDraftPicks() {
    this.setData({ draftPicksLoading: true });
    try {
      const data = await listMine("drafts", { fresh: true });
      this.setData({ draftPicks: data.items.map(toDraftPick), draftPicksLoading: false });
    } catch {
      this.setData({ draftPicksLoading: false });
    }
  },
  onPickNewDraft() {
    if (this.data.saving || this.data.publishing || this.data.aiExtracting) return;
    localDraftStore.clear();
    const campus = (this.data.campus as Campus) || "南校区";
    this.setData({
      ...blankFields(campus, (code) => savedPlaces.list(code)),
      ...editorState(this.data.campuses as Campus[]),
      aiExtractEnabled: this.data.aiExtractEnabled,
      draftPicks: this.data.draftPicks,
    });
    setNavTitle("compose");
  },
  onPickSavedDraft(event: ChoiceEvent) {
    if (this.data.saving || this.data.publishing || this.data.aiExtracting) return;
    const listingId = String(event.currentTarget.dataset.value || "");
    if (!listingId || listingId === this.data.selectedDraftId) return;
    this.setData({ selectedDraftId: listingId, publishError: "" });
    void this.restoreRemoteDraft(listingId);
  },
  async restoreRemoteDraft(listingId: string) {
    try {
      const draft = await loadDraft(listingId);
      const images = await resolveTempFileUrlMap(
        draft.media.map((item) => item.path),
        wx.cloud,
      );
      const media = draft.media.map((item) => ({
        ...item,
        path: displayUrlFor(item.path, images) || item.path,
      }));
      const phase = isPublished(draft.status) ? "saved" : draft.title && draft.price ? "review" : "compose";
      this.applyDraft({ ...draft, media }, { phase, selectedDraftId: listingId });
      setNavTitle(phase, draft.status);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  onShow() {
    setNavTitle(this.data.phase, this.data.statusText);
  },
  onTitleInput(event: InputEvent) {
    this.setData({ title: event.detail.value, titleError: "" });
  },
  onDescriptionInput(event: InputEvent) {
    this.setData({ description: event.detail.value });
  },
  onPriceInput(event: InputEvent) {
    this.setData({ price: event.detail.value, priceError: "" });
  },
  onCondition(event: ChoiceEvent) {
    const condition = String(event.currentTarget.dataset.value || "") as Condition;
    if (!CONDITIONS.includes(condition)) return;
    this.setData({ condition, publishError: "" });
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
    this.setData({
      meetupNote: String(event.currentTarget.dataset.name || event.currentTarget.dataset.value || ""),
    });
  },
  onChooseMedia() {
    wx.chooseMedia({
      count: 6 - this.data.media.length,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: ({ tempFiles }) => {
        tempFiles.forEach((file) => {
          void this.uploadListingImage(file.tempFilePath);
        });
      },
    });
  },
  persistLocal() {
    const listingId = asServerListingId(this.data.listingId) || "";
    const current = localDraftStore.read() || {
      listingId,
      version: this.data.expectedVersion || 1,
      title: this.data.title,
      description: this.data.description,
      categoryId: categoryIdFromLabel(this.data.category),
      categoryName: this.data.category,
      price: this.data.price,
      condition: this.data.condition,
      campusCode: campusCode(this.data.campus),
      meetupSpotId: null,
      meetupNote: this.data.meetupNote.trim(),
      status: "draft",
      feedback: "none",
      feedbackMessage: null,
      media: [],
      updatedAt: Date.now(),
    };
    localDraftStore.write({
      ...current,
      listingId: listingId || asServerListingId(current.listingId) || "",
      title: this.data.title,
      description: this.data.description,
      price: this.data.price,
      media: this.data.media,
      meetupSpotId: null,
      meetupNote: this.data.meetupNote.trim(),
      campusCode: campusCode(this.data.campus),
      updatedAt: Date.now(),
    });
  },
  onRemoveMedia(event: ChoiceEvent) {
    this.setData({
      media: this.data.media.filter((_, index) => index !== Number(event.currentTarget.dataset.index)),
      mediaError: "",
    });
    this.persistLocal();
  },
  onRetryMedia(event: ChoiceEvent) {
    const index = Number(event.currentTarget.dataset.index);
    const item = this.data.media[index];
    if (!item || item.status === "uploading" || !item.path) return;
    void this.uploadListingImage(item.path, item.mediaId, index);
  },
  async uploadListingImage(path: string, mediaId = newLocalId("med"), replaceIndex?: number) {
    const pending: LocalMedia = { mediaId, path, progress: 8, status: "uploading" };
    const media =
      typeof replaceIndex === "number"
        ? this.data.media.map((item, index) => (index === replaceIndex ? pending : item))
        : [...this.data.media, pending];
    this.setData({ media, mediaError: "" });
    this.persistLocal();
    try {
      const compressed = await new Promise<string>((resolve) => {
        wx.compressImage({
          src: path,
          quality: 80,
          success: (result) => resolve(result.tempFilePath),
          fail: () => resolve(path),
        });
      });
      const info = await new Promise<{ size: number }>((resolve, reject) => {
        wx.getFileSystemManager().getFileInfo({
          filePath: compressed,
          success: resolve,
          fail: reject,
        });
      });
      const draft = await this.persistDraft();
      this.setData({ listingId: draft.listingId, expectedVersion: draft.version });
      const uploaded = await uploadDraftImage({
        listingId: draft.listingId,
        filePath: compressed,
        byteSize: info.size,
        uploader: wx.cloud,
      });
      this.setData({
        listingId: draft.listingId,
        expectedVersion: draft.version,
        media: this.data.media.map((item) =>
          item.mediaId === mediaId
            ? { mediaId: uploaded.mediaId, path: compressed, progress: 100, status: "uploaded" as const }
            : item,
        ),
        mediaError: "",
      });
      this.persistLocal();
    } catch (error) {
      const failure = error instanceof ApiError ? error : null;
      this.setData({
        media: this.data.media.map((item) =>
          item.mediaId === mediaId ? { ...item, status: "failed" as const } : item,
        ),
        mediaError:
          failure?.code === "INVALID_STATE"
            ? "当前草稿正在处理中，请稍后再传图或重试"
            : failure && ["NETWORK", "TIMEOUT", "OFFLINE"].indexOf(failure.code) >= 0
            ? `${failure.message}，点格子重试`
            : "有照片上传失败，点格子重试",
      });
    }
  },
  onNext() {
    const mediaError = mediaGateMessage(this.data.media);
    const nextPriceError = priceMessage(this.data.price);
    const nextTitleError = titleMessage(this.data.title);
    if (mediaError || nextPriceError || nextTitleError) {
      this.setData({
        mediaError,
        priceError: nextPriceError,
        titleError: nextTitleError,
      });
      return;
    }
    const drafted = buildListingDraft(this.data.description || this.data.title);
    this.setData({
      title: this.data.title.trim() || drafted.title,
      category: this.data.category || drafted.category,
      condition: this.data.condition || drafted.condition,
      phase: "review",
      mediaError: "",
      priceError: "",
      titleError: "",
      publishError: "",
    });
    setNavTitle("review");
  },
  onEdit() {
    this.setData({ phase: "compose" });
    setNavTitle("compose");
  },
  async onAiExtract() {
    if (this.data.aiExtracting || this.data.saving || this.data.publishing) return;
    if (!this.data.aiExtractEnabled) {
      wx.showToast({ title: "AI 提取功能暂未开放", icon: "none" });
      return;
    }
    const mediaSnapshot = this.data.media;
    const mediaIds = mediaSnapshot
      .filter((item) => item.status === "uploaded" && MEDIA_ID_PATTERN.test(item.mediaId))
      .map((item) => item.mediaId);
    if (!mediaIds.length) {
      this.setData({ mediaError: "请先上传至少一张照片再使用 AI 提取" });
      return;
    }
    this.setData({
      aiExtracting: true,
      aiJobError: "",
      aiJobStatus: "queued",
      aiSuggestionReady: false,
      aiSuggestionLowConfidence: false,
    });
    try {
      const ai = await loadAiGateway();
      // Sync mediaOrder before extract so deleted photos stay gone; keep local
      // media snapshot so applyDraft cannot resurrect server-side leftovers.
      this.setData({ aiJobError: "先同步草稿…" });
      const draft = await this.persistDraft();
      this.applyDraft(draft, { media: mediaSnapshot });
      this.setData({ aiJobError: "" });
      const queued = await ai.requestListingAiExtraction({
        listingId: draft.listingId,
        mediaIds,
        title: this.data.title.trim() || undefined,
        description: this.data.description.trim() || undefined,
      });
      this.setData({ aiJobId: queued.job.jobId, aiJobStatus: queued.job.status });
      await this.refreshAiExtractionJob(queued.job.jobId);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      const message = failure.code === "INVALID_STATE"
        ? "当前照片不可用于提取，请换图或稍后再试"
        : failure.message;
      this.setData({ aiJobError: message, aiJobStatus: "" });
      wx.showToast({ title: message, icon: "none" });
    } finally {
      this.setData({ aiExtracting: false });
    }
  },
  async refreshAiExtractionJob(jobId?: string) {
    const currentJobId = jobId || this.data.aiJobId;
    if (!currentJobId) return;
    try {
      const ai = await loadAiGateway();
      const job = await ai.getAiExtractionJob(currentJobId);
      const suggestions = ai.toAdoptableSuggestions(job);
      const failed = job.status === "failed";
      const retrying = (job.status === "queued" || job.status === "running") && Boolean(job.errorCode);
      this.setData({
        aiJobStatus: job.status,
        aiJobError: failed
          ? aiExtractErrorMessage(job.errorCode)
          : retrying
          ? "识别未成功，正在重试…"
          : "",
        aiSuggestionReady: job.status === "succeeded" && Boolean(job.result),
        aiSuggestionLowConfidence: suggestions.lowConfidence,
      });
      if (job.status === "queued" || job.status === "running") {
        setTimeout(() => void this.refreshAiExtractionJob(currentJobId), 1200);
      }
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ aiJobError: failure.message });
    }
  },
  async onApplyAiSuggestions() {
    const jobId = this.data.aiJobId;
    if (!jobId) return;
    try {
      const ai = await loadAiGateway();
      const job = await ai.getAiExtractionJob(jobId);
      const suggestions = ai.toAdoptableSuggestions(job);
      if (!suggestions.fieldKeys.length) {
        this.setData({ aiJobError: "AI 没有返回可采用的建议" });
        return;
      }
      await ai.recordAiExtractionAdoption(jobId, suggestions.fieldKeys);
      const next: Record<string, unknown> = {
        aiSuggestionReady: false,
        aiSuggestionLowConfidence: false,
        aiJobError: "",
        titleError: "",
        priceError: "",
      };
      if (suggestions.fields.title != null) next.title = suggestions.fields.title;
      if (suggestions.fields.description != null) next.description = suggestions.fields.description;
      if (suggestions.fields.price != null) next.price = suggestions.fields.price;
      if (suggestions.fields.condition && CONDITIONS.includes(suggestions.fields.condition as Condition)) {
        next.condition = suggestions.fields.condition;
      }
      if (suggestions.fields.category) next.category = suggestions.fields.category;
      this.setData(next);
      this.persistLocal();
      wx.showToast({ title: "建议已填入，请确认后发布", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ aiJobError: failure.message });
    }
  },
  applyDraft(draft: LocalDraft, extra: Record<string, unknown> = {}) {
    const campus = campusFromCode(draft.campusCode);
    this.setData({
      listingId: draft.listingId,
      expectedVersion: draft.version,
      title: draft.title || this.data.title,
      description: draft.description || this.data.description,
      price: draft.price || this.data.price,
      condition: CONDITIONS.includes(draft.condition as Condition)
        ? (draft.condition as Condition)
        : this.data.condition,
      campus,
      meetupNote: draft.meetupNote || "",
      savedPlaces: savedPlaces.list(campusCode(campus)),
      media: draft.media.length ? draft.media : this.data.media,
      statusText: draft.status,
      listed: isPublished(draft.status),
      canAppeal: draft.status === "needs_edit" || draft.status === "blocked",
      feedbackMessage: draft.feedbackMessage || "",
      ...extra,
    });
  },
  persistDraft() {
    const mediaOrder = this.data.media
      .filter((item) => item.status === "uploaded" && MEDIA_ID_PATTERN.test(item.mediaId))
      .map((item) => item.mediaId);
    return saveDraft({
      listingId: asServerListingId(this.data.listingId),
      expectedVersion: this.data.expectedVersion,
      title: this.data.title.trim(),
      description: this.data.description.trim(),
      categoryId: categoryIdFromLabel(this.data.category),
      price: this.data.price,
      condition: this.data.condition,
      campusCode: campusCode(this.data.campus),
      meetupSpotId: null,
      meetupNote: this.data.meetupNote.trim(),
      mediaOrder,
      localMedia: this.data.media,
    });
  },
  applyInputError(failure: ApiError): Record<string, string> {
    if (failure.field === "media") return { mediaError: "至少需要一张已上传的照片" };
    if (failure.field === "price") return { priceError: "价格需要是有效金额" };
    if (failure.field === "title") return { titleError: "请填写标题" };
    if (failure.field === "condition") return { publishError: "请选择成色" };
    return { publishError: failure.message };
  },
  async onSaveDraft() {
    if (this.data.saving || this.data.publishing) return;
    this.setData({ saving: true, publishError: "", mediaError: "", priceError: "", titleError: "" });
    try {
      const draft = await this.persistDraft();
      this.applyDraft(draft, {
        phase: "saved",
        publishError: "",
        selectedDraftId: draft.listingId,
      });
      setNavTitle("saved", draft.status);
      void this.loadDraftPicks();
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData(this.applyInputError(failure));
    } finally {
      this.setData({ saving: false });
    }
  },
  async onPublish() {
    if (this.data.publishing || this.data.saving) return;
    const mediaError = mediaGateMessage(this.data.media);
    const nextPriceError = priceMessage(this.data.price);
    const nextTitleError = titleMessage(this.data.title);
    if (mediaError || nextPriceError || nextTitleError) {
      this.setData({ mediaError, priceError: nextPriceError, titleError: nextTitleError });
      if (this.data.phase !== "review") {
        this.setData({ phase: "review" });
        setNavTitle("review");
      }
      return;
    }
    this.setData({ publishing: true, publishError: "", mediaError: "", priceError: "", titleError: "" });
    try {
      const draft = await this.persistDraft();
      this.applyDraft(draft);
      const published = await publishDraft(draft.listingId, draft.version);
      this.applyDraft(published, { phase: "saved", publishError: "" });
      setNavTitle("saved", published.status);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({
        phase: "review",
        ...this.applyInputError(failure),
      });
      setNavTitle("review");
    } finally {
      this.setData({ publishing: false });
    }
  },
  onAgain() {
    localDraftStore.clear();
    const campus = (this.data.campus as Campus) || "南校区";
    this.setData({
      ...blankFields(campus, (code) => savedPlaces.list(code)),
      ...editorState(this.data.campuses as Campus[]),
      aiExtractEnabled: this.data.aiExtractEnabled,
      draftPicks: this.data.draftPicks,
    });
    setNavTitle("compose");
    void this.loadDraftPicks();
  },
  onDone() {
    createPlazaStore(wx).write("sell");
    wx.switchTab({ url: "/pages/home/index" });
  },
  onAppeal() {
    const listingId = asServerListingId(this.data.listingId);
    const version = this.data.expectedVersion;
    if (!listingId || !version) return;
    wx.navigateTo({
      url: `/pages/appeal/index?listingId=${encodeURIComponent(listingId)}&version=${version}`,
    });
  },
});
