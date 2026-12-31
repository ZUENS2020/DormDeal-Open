import { ICONS } from "../../design/icons";
import { ApiError } from "../../services/api/errors";
import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import {
  getCachedContext,
  getCachedMessages,
  setCachedContext,
  setCachedMessages,
} from "../../services/im-cache";
import { ensureImLogin, subscribeImMessages } from "../../services/im-client";
import {
  listChatMessages,
  peerCampusLabel,
  peerDisplayName,
  peerFallbackLabel,
  peerInitial,
  sendChatMessage,
  transitionDeal,
  type ImContextView,
} from "../../services/im-gateway";
import { bubbleFromChatMessage, mergeBubbles, type ChatBubble } from "../../services/im-map";
import { uploadChatMedia } from "../../services/media-gateway";
import {
  acceptOffer,
  counterOffer,
  createOffer,
  fetchOfferBoard,
  rejectOffer,
  withdrawOffer,
} from "../../services/offer-gateway";
import { EMPTY_OFFER_STRIP, paintOfferStrip } from "../../services/offer-view";
import { profileOverviewRoute } from "../../services/profile-gateway";
import { session } from "../../services/runtime";
import { newLocalId } from "../../stores/listing-draft";
import { createAutoRefresh } from "../../utils/auto-refresh";
import { sessionWaitErrorMessage, waitForSessionReady } from "../../utils/wait-session";
import { readCachedAvatarUrl } from "../../utils/wx-profile";

let refresher: ReturnType<typeof createAutoRefresh> | undefined;
let unsubscribeIm: (() => void) | undefined;
let bootGeneration = 0;
type RealtimeState = "checking" | "ready" | "off";

function selfPaint() {
  const profile = session.getState().profile;
  const nickname = profile?.nickname?.trim() || "我";
  const avatarPath = profile?.avatarPath?.trim() || "";
  return {
    myAvatarPath: avatarPath,
    myAvatarUrl: readCachedAvatarUrl(),
    myInitial: peerInitial(nickname),
  };
}

function peerPaint(context: ImContextView) {
  const name = peerDisplayName(
    context.peerNickname,
    context.kind,
    context.myRole,
    context.peerUserId,
  );
  return {
    peerFallback: peerFallbackLabel(context.kind, context.myRole),
    peerName: name,
    peerInitial: peerInitial(name),
    peerAvatarPath: context.peerAvatarPath || "",
    peerAvatarUrl: "",
    peerCampus: peerCampusLabel(context.peerCampusStatus),
    peerMeta: context.peerSchoolName?.trim() || "",
    ...selfPaint(),
  };
}

function paintContext(
  context: ImContextView,
  messages: ChatBubble[],
  realtimeState: RealtimeState,
) {
  const last = messages[messages.length - 1];
  const realtimeReady = realtimeState === "ready";
  return {
    missing: false,
    loading: false,
    errorText: "",
    context,
    ...peerPaint(context),
    messages,
    realtimeReady,
    realtimeState,
    realtimeHint: realtimeState === "off" ? "实时推送暂不可用，消息仍可正常发送" : "",
    composerHint: "发消息",
    anchor: last ? `msg-${last.messageId}` : "chat-end",
  };
}

async function withMediaUrls(items: ChatBubble[]): Promise<ChatBubble[]> {
  const paths = items.map((item) => item.mediaPath).filter(Boolean);
  if (!paths.length) return items;
  try {
    const urls = await resolveTempFileUrlMap(paths, wx.cloud);
    return items.map((item) => ({
      ...item,
      mediaUrl: item.mediaPath ? displayUrlFor(item.mediaPath, urls) : "",
    }));
  } catch {
    return items;
  }
}

Page({
  data: {
    icons: ICONS,
    missing: false,
    loading: true,
    errorText: "",
    contextId: "",
    draft: "",
    sending: false,
    busy: false,
    realtimeReady: false,
    realtimeState: "checking" as RealtimeState,
    realtimeHint: "",
    composerHint: "发消息",
    context: {
      listingTitle: "",
      listingId: null,
      wantedId: null,
      kind: "listing",
      peerNickname: "",
      peerCampusStatus: null,
      peerSchoolName: null,
      peerUserId: "",
      myRole: "buyer",
      confirmHint: "",
      canConfirm: false,
      canCancel: false,
      locked: false,
    } as ImContextView | Record<string, unknown>,
    peerFallback: "发布人",
    peerName: "发布人",
    peerInitial: "发",
    peerAvatarPath: "",
    peerAvatarUrl: "",
    myAvatarPath: "",
    myAvatarUrl: "",
    myInitial: "我",
    peerCampus: "",
    peerMeta: "",
    messages: [] as ChatBubble[],
    anchor: "chat-end",
    offerStrip: { ...EMPTY_OFFER_STRIP },
    offerBusy: false,
    listingVersion: 0,
  },
  onLoad(options: Record<string, string | undefined>) {
    const contextId = options.contextId || "";
    this.setData({ contextId });
    if (!contextId) {
      this.setData({ missing: true, loading: false });
      return;
    }
    const cached = getCachedContext(contextId);
    const cachedMessages = getCachedMessages(contextId) ?? [];
    if (cached) {
      this.setData(paintContext(cached, cachedMessages, this.data.realtimeState as RealtimeState));
      void this.resolveAvatars();
    }
    // TIM offline → short polling; TIM online still polls as durable recovery.
    refresher = createAutoRefresh(() => this.reload(true), {
      minIntervalMs: () => (this.data.realtimeReady ? 25_000 : 7_000),
      tickMs: () => (this.data.realtimeReady ? 30_000 : 8_000),
    });
    void this.boot();
  },
  async boot() {
    const generation = ++bootGeneration;
    const outcome = await waitForSessionReady(session);
    if (generation !== bootGeneration) return;
    if (outcome !== "ready") {
      this.setData({
        loading: false,
        errorText: sessionWaitErrorMessage(outcome, session.getState().error?.message),
      });
      return;
    }
    void refresher?.run(true);
  },
  onShow() {
    this.setData(selfPaint());
    void this.resolveAvatars();
    refresher?.start();
    if (session.getState().status === "ready") {
      void refresher?.run(false);
    } else if (this.data.contextId) {
      void this.boot();
    }
  },
  onHide() {
    refresher?.stop();
  },
  onUnload() {
    bootGeneration += 1;
    refresher?.stop();
    refresher = undefined;
    unsubscribeIm?.();
    unsubscribeIm = undefined;
  },
  onPullDownRefresh() {
    void refresher?.run(true).finally(() => wx.stopPullDownRefresh());
  },
  onReload() {
    if (session.getState().status !== "ready") {
      void session.refresh();
      void this.boot();
      return;
    }
    void refresher?.run(true);
  },
  listenIm(contextId: string) {
    unsubscribeIm?.();
    unsubscribeIm = subscribeImMessages(contextId, (incoming) => {
      if (this.data.contextId !== contextId || !incoming.length) return;
      void (async () => {
        const enriched = await withMediaUrls(incoming);
        const messages = mergeBubbles(this.data.messages, enriched);
        setCachedMessages(contextId, messages);
        const last = messages[messages.length - 1];
        this.setData({ messages, anchor: last ? `msg-${last.messageId}` : "chat-end" });
      })();
    });
  },
  async resolveAvatars() {
    const peerPath = String(this.data.peerAvatarPath || "").trim();
    const myPath = String(this.data.myAvatarPath || "").trim();
    const paths = [peerPath, myPath].filter(Boolean);
    if (!paths.length) {
      const local = readCachedAvatarUrl();
      if (local && local !== this.data.myAvatarUrl) this.setData({ myAvatarUrl: local });
      return;
    }
    try {
      // Only use resolved https temp URLs — cloud:// fallback would look like a broken image.
      const map = await resolveTempFileUrlMap(paths, wx.cloud);
      const peerAvatarUrl = (peerPath && map.get(peerPath)) || "";
      const myAvatarUrl =
        (myPath && map.get(myPath)) || readCachedAvatarUrl() || this.data.myAvatarUrl;
      this.setData({
        peerAvatarUrl: peerAvatarUrl || this.data.peerAvatarUrl,
        myAvatarUrl,
      });
    } catch {
      /* avatar preview is optional */
    }
  },
  async reload(silent: boolean) {
    const contextId = this.data.contextId;
    const profileId = session.getState().profile?.profileId;
    if (!contextId) return false;
    if (!profileId || session.getState().status !== "ready") {
      if (!silent && !this.data.messages.length && !getCachedContext(contextId)) {
        this.setData({ loading: false, errorText: this.data.errorText || "请先完成登录" });
      }
      return false;
    }
    const cached = getCachedContext(contextId);
    const cachedMessages = getCachedMessages(contextId) ?? this.data.messages;
    if (!silent) {
      if (cached) {
        this.setData(
          paintContext(cached, cachedMessages, this.data.realtimeState as RealtimeState),
        );
        void this.resolveAvatars();
      } else this.setData({ loading: true, errorText: "" });
    }
    try {
      const [listResult, realtime] = await Promise.all([
        listChatMessages(contextId),
        ensureImLogin(profileId).catch(() => "off" as const),
      ]);
      const context = listResult.context;
      setCachedContext(context);
      const bubbles = await withMediaUrls(
        listResult.items.map((item) => bubbleFromChatMessage(item)),
      );
      const messages = mergeBubbles(cachedMessages, bubbles);
      setCachedMessages(contextId, messages);
      const realtimeState: RealtimeState = realtime === "ready" ? "ready" : "off";
      const realtimeReady = realtimeState === "ready";
      this.setData(paintContext(context, messages, realtimeState));
      void this.resolveAvatars();
      void this.loadOfferBoard();
      if (realtimeReady) this.listenIm(contextId);
      else {
        unsubscribeIm?.();
        unsubscribeIm = undefined;
      }
      return true;
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      if (silent && this.data.messages.length) return false;
      this.setData({
        loading: false,
        errorText: failure.code === "RESOURCE_NOT_FOUND" ? "" : failure.message,
        missing: failure.code === "RESOURCE_NOT_FOUND",
      });
      return false;
    }
  },
  onDraft(event: WechatMiniprogram.Input) {
    this.setData({ draft: event.detail.value });
  },
  async loadOfferBoard() {
    const context = this.data.context as ImContextView;
    if (context.kind !== "listing" || !context.listingId) return;
    try {
      const board = await fetchOfferBoard(context.listingId);
      if (this.data.contextId !== context.contextId) return;
      this.setData({
        offerStrip: paintOfferStrip({
          offers: board.offers,
          myRole: context.myRole,
          peerUserId: context.peerUserId,
          listingActive: board.listing.status === "active",
          now: Date.now(),
        }),
        listingVersion: board.listing.version,
      });
    } catch {
      /* 面板拉取失败不打断聊天，下一轮轮询会重试 */
    }
  },
  promptAmount(title: string, placeholder: string): Promise<string | null> {
    return new Promise((resolve) => {
      wx.showModal({
        title,
        editable: true,
        placeholderText: placeholder,
        confirmText: "确定",
        success: (res) => resolve(res.confirm ? String(res.content || "").trim() : null),
        fail: () => resolve(null),
      });
    });
  },
  validAmount(raw: string): boolean {
    return /^\d{1,8}(\.\d{1,2})?$/.test(raw);
  },
  async runOffer(action: () => Promise<unknown>, successTitle: string) {
    if (this.data.offerBusy) return;
    this.setData({ offerBusy: true });
    try {
      await action();
      wx.showToast({ title: successTitle, icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      if (failure.code === "CONFLICT") {
        wx.showToast({ title: "出价或商品状态已变化，正在刷新", icon: "none" });
      } else {
        wx.showToast({ title: failure.message, icon: "none" });
      }
    } finally {
      this.setData({ offerBusy: false });
      void this.loadOfferBoard();
    }
  },
  async onOfferCreate() {
    if (this.data.offerBusy) return;
    const context = this.data.context as ImContextView;
    if (!context.listingId) return;
    const raw = await this.promptAmount("出个价", "例如 88 或 88.50");
    if (raw === null) return;
    if (!this.validAmount(raw)) {
      wx.showToast({ title: "金额最多两位小数", icon: "none" });
      return;
    }
    await this.runOffer(
      () => createOffer({ listingId: context.listingId as string, amount: raw }),
      "已出价",
    );
  },
  async onOfferCounter() {
    if (this.data.offerBusy) return;
    const strip = this.data.offerStrip;
    if (!strip.offerId || !strip.version) return;
    const raw = await this.promptAmount("还个价", "例如 95");
    if (raw === null) return;
    if (!this.validAmount(raw)) {
      wx.showToast({ title: "金额最多两位小数", icon: "none" });
      return;
    }
    await this.runOffer(
      () => counterOffer({ offerId: strip.offerId, amount: raw, expectedVersion: strip.version }),
      "已还价",
    );
  },
  async onOfferAccept() {
    if (this.data.offerBusy) return;
    const strip = this.data.offerStrip;
    if (!strip.offerId || !strip.version || !this.data.listingVersion) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "按这个价成交？",
        content: "接受后商品会立即锁定给你们俩，其他买家的出价会被拒绝。钱和货请线下当面完成。",
        confirmText: "接受",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    await this.runOffer(
      () =>
        acceptOffer({
          offerId: strip.offerId,
          expectedVersion: strip.version,
          expectedListingVersion: this.data.listingVersion,
        }),
      "已成交",
    );
  },
  async onOfferReject() {
    if (this.data.offerBusy) return;
    const strip = this.data.offerStrip;
    if (!strip.offerId || !strip.version) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "拒绝这个价？",
        content: "拒绝后本轮出价结束，对方仍可重新出价。",
        confirmText: "拒绝",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    await this.runOffer(
      () => rejectOffer({ offerId: strip.offerId, expectedVersion: strip.version }),
      "已拒绝",
    );
  },
  async onOfferWithdraw() {
    if (this.data.offerBusy) return;
    const strip = this.data.offerStrip;
    if (!strip.offerId || !strip.version) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "撤回出价？",
        content: "撤回后本轮出价结束。",
        confirmText: "撤回",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    await this.runOffer(
      () => withdrawOffer({ offerId: strip.offerId, expectedVersion: strip.version }),
      "已撤回",
    );
  },
  onOpenListing() {
    const context = this.data.context as ImContextView;
    if (context.kind === "wanted" && context.wantedId) {
      wx.navigateTo({ url: `/pages/listing-detail/index?id=${context.wantedId}&plaza=want` });
      return;
    }
    if (context.listingId) {
      wx.navigateTo({ url: `/pages/listing-detail/index?id=${context.listingId}&plaza=sell` });
    }
  },
  onOpenPeer() {
    const context = this.data.context as ImContextView;
    const url = profileOverviewRoute(context.peerUserId);
    if (url) wx.navigateTo({ url });
  },
  onPreviewImage(event: WechatMiniprogram.TouchEvent) {
    const url = String(event.currentTarget.dataset.url || "");
    if (!url) return;
    const urls = this.data.messages
      .filter((item) => item.kind === "image" && item.mediaUrl)
      .map((item) => item.mediaUrl);
    wx.previewImage({ current: url, urls: urls.length ? urls : [url] });
  },
  onOpenFile(event: WechatMiniprogram.TouchEvent) {
    const url = String(event.currentTarget.dataset.url || "");
    const name = String(event.currentTarget.dataset.name || "附件");
    if (!url) {
      wx.showToast({ title: "文件暂不可用", icon: "none" });
      return;
    }
    wx.showLoading({ title: "打开中", mask: true });
    wx.downloadFile({
      url,
      success: (res) => {
        wx.hideLoading();
        if (res.statusCode !== 200 || !res.tempFilePath) {
          wx.showToast({ title: "下载失败", icon: "none" });
          return;
        }
        wx.openDocument({
          filePath: res.tempFilePath,
          showMenu: true,
          fail: () => wx.showToast({ title: `无法打开 ${name}`, icon: "none" }),
        });
      },
      fail: () => {
        wx.hideLoading();
        wx.showToast({ title: "下载失败", icon: "none" });
      },
    });
  },
  async appendSent(message: ChatBubble) {
    const context = this.data.context as ImContextView;
    const enriched = (await withMediaUrls([message]))[0] ?? message;
    const messages = mergeBubbles(this.data.messages, [enriched]);
    setCachedMessages(context.contextId, messages);
    this.setData({
      ...paintContext(context, messages, this.data.realtimeState as RealtimeState),
      draft: "",
      sending: false,
    });
  },
  async onSend() {
    const body = this.data.draft.trim();
    if (!body || this.data.sending) return;
    this.setData({ sending: true });
    try {
      const contextId = this.data.contextId;
      const clientMessageId = newLocalId("cmsg");
      const result = await sendChatMessage({ contextId, clientMessageId, kind: "text", body });
      setCachedContext(result.context);
      await this.appendSent(bubbleFromChatMessage(result.message));
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ sending: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  onPickImage() {
    if (this.data.sending) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      success: (res) => {
        const file = res.tempFiles?.[0];
        if (!file?.tempFilePath) return;
        void this.sendMedia({
          kind: "image",
          filePath: file.tempFilePath,
          fileName: "image.jpg",
          byteSize: file.size || 0,
          mime: "image/jpeg",
        });
      },
    });
  },
  onPickFile() {
    if (this.data.sending) return;
    wx.chooseMessageFile({
      count: 1,
      type: "file",
      success: (res) => {
        const file = res.tempFiles?.[0];
        if (!file?.path) return;
        void this.sendMedia({
          kind: "file",
          filePath: file.path,
          fileName: file.name || "附件",
          byteSize: file.size || 0,
        });
      },
    });
  },
  async sendMedia(input: {
    kind: "image" | "file";
    filePath: string;
    fileName: string;
    byteSize: number;
    mime?: string;
  }) {
    if (this.data.sending) return;
    if (input.byteSize > 20 * 1024 * 1024) {
      wx.showToast({ title: "文件太大（最多 20MB）", icon: "none" });
      return;
    }
    this.setData({ sending: true });
    const clientMessageId = newLocalId("cmsg");
    try {
      const uploaded = await uploadChatMedia({
        contextId: this.data.contextId,
        clientMessageId,
        filePath: input.filePath,
        fileName: input.fileName,
        mime: input.mime,
        uploader: wx.cloud,
      });
      const result = await sendChatMessage({
        contextId: this.data.contextId,
        clientMessageId,
        kind: input.kind,
        body: input.kind === "file" ? input.fileName : undefined,
        mediaPath: uploaded.cloudPath,
        mediaName: input.fileName,
        mediaBytes: input.byteSize || undefined,
        mime: uploaded.mime,
      });
      setCachedContext(result.context);
      await this.appendSent(
        bubbleFromChatMessage(result.message, input.kind === "image" ? input.filePath : ""),
      );
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ sending: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  onOpenDeal() {
    wx.navigateTo({
      url: `/pages/deal/index?contextId=${encodeURIComponent(this.data.contextId)}`,
    });
  },
  async onConfirm() {
    if (this.data.busy) return;
    const context = this.data.context as ImContextView;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "确认成交？",
        content:
          context.kind === "wanted"
            ? "双方都确认后，这条求购会从广场锁定。钱和货请线下当面完成，平台不经手款项。"
            : "双方都确认后，这条闲置会从广场锁定。钱和货请线下当面完成，平台不经手款项。",
        confirmText: "确认",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    this.setData({ busy: true });
    try {
      const next = await transitionDeal(this.data.contextId, "confirm");
      this.setData({ context: next, busy: false });
      wx.showToast({ title: next.locked ? "已锁定" : "已确认", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ busy: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  async onCancel() {
    if (this.data.busy) return;
    const locked = Boolean((this.data.context as ImContextView).locked);
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: locked ? "取消锁定？" : "撤回确认？",
        content: locked ? "取消后帖会重新出现在广场。" : "撤回后需要重新确认。",
        confirmText: locked ? "取消锁定" : "撤回",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    this.setData({ busy: true });
    try {
      const context = await transitionDeal(this.data.contextId, "cancel");
      this.setData({ context, busy: false });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ busy: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
});
