import {
  LISTING_ID_PATTERN,
  WANTED_ID_PATTERN,
  ListingPublicViewSchema,
  WantedViewSchema,
} from "@dormdeal/contracts";

import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { ApiError } from "../../services/api/errors";
import { openChatContext } from "../../services/im-gateway";
import { profileOverviewRoute } from "../../services/profile-gateway";
import {
  asPriceText,
  listingStatusLabel,
  removeListing,
  wantedStatusLabel,
} from "../../services/listing-gateway";
import type { PlazaKind } from "../../services/plaza-search";
import { hideRecommendation, recordListingView, setFavorite } from "../../services/recommendation";
import { api, session } from "../../services/runtime";

type ViewSource = "feed" | "search" | "favorite" | "history" | "match" | "direct";

function decodeOption(value: string | undefined): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function paintCard(
  plaza: PlazaKind,
  card: {
    title: string;
    description: string;
    price: string | null;
    categoryName: string | null;
    campusName: string | null;
    meetupNote?: string | null;
    meetupSpotName?: string | null;
    images?: string[];
    listingId?: string;
    wantedId?: string;
    ownerProfileId?: string;
    version?: number;
    isOwner?: boolean;
    isFavorited?: boolean;
    status?: string;
  },
) {
  const canRemove =
    plaza !== "want" &&
    Boolean(card.isOwner) &&
    (card.status === "active" ||
      card.status === "reserved" ||
      card.status === "moderation_pending");
  const price = asPriceText(card.price);
  const canChat =
    !card.isOwner &&
    (card.status === "active" || card.status === "reserved") &&
    Boolean(plaza === "want" ? card.wantedId : card.listingId);
  return {
    missing: false,
    plaza,
    listingId: card.listingId || "",
    wantedId: card.wantedId || "",
    ownerProfileId: card.ownerProfileId || "",
    version: card.version || 0,
    isOwner: Boolean(card.isOwner),
    canRemove,
    removing: false,
    statusLabel:
      plaza === "want"
        ? wantedStatusLabel(card.status || "active")
        : listingStatusLabel(card.status || "active"),
    title: card.title,
    description: card.description,
    priceLabel: price
      ? `${plaza === "want" ? "预算 ¥" : "¥"}${price}`
      : plaza === "want"
        ? "预算不限"
        : "",
    category: card.categoryName || "",
    campus: card.campusName || "",
    location: (() => {
      const note = (card.meetupNote || card.meetupSpotName || "").trim();
      const campus = (card.campusName || "").trim();
      if (note && campus) return `${campus} · ${note}`;
      return note || campus || "";
    })(),
    images: card.images || [],
    canChat,
    chatting: false,
    isFavorited: Boolean(card.isFavorited),
    canFavorite: plaza === "sell" && !card.isOwner && card.status === "active",
    favoriteBusy: false,
    canHide: !card.isOwner && card.status === "active",
    hideBusy: false,
  };
}

Page({
  data: {
    missing: false,
    plaza: "sell" as PlazaKind,
    listingId: "",
    wantedId: "",
    ownerProfileId: "",
    version: 0,
    isOwner: false,
    canRemove: false,
    removing: false,
    statusLabel: "在售",
    title: "",
    description: "",
    priceLabel: "",
    category: "",
    campus: "",
    location: "",
    images: [] as string[],
    canChat: false,
    chatting: false,
    isFavorited: false,
    canFavorite: false,
    favoriteBusy: false,
    canHide: false,
    hideBusy: false,
    viewSource: "direct" as ViewSource,
    searchQuery: "",
  },
  async onLoad(options: Record<string, string | undefined>) {
    const id = options.id || "";
    const plaza: PlazaKind = options.plaza === "want" ? "want" : "sell";
    const source: ViewSource =
      options.source === "feed" ||
      options.source === "search" ||
      options.source === "favorite" ||
      options.source === "history" ||
      options.source === "match"
        ? options.source
        : "direct";
    this.setData({ plaza, viewSource: source, searchQuery: decodeOption(options.query) });
    if (!id) {
      this.setData({ missing: true });
      return;
    }
    if (session.getState().status === "ready") {
      await this.loadLive(id, plaza);
      return;
    }
    const stop = session.subscribe((state) => {
      if (state.status === "ready") {
        stop();
        void this.loadLive(id, plaza);
        return;
      }
      if (state.status === "error") {
        stop();
        this.setData({ missing: true });
      }
    });
  },
  async loadLive(id: string, plaza: PlazaKind) {
    try {
      if (plaza === "want") {
        if (!WANTED_ID_PATTERN.test(id)) {
          this.setData({ missing: true });
          return;
        }
        const data = await api.request(
          "wanted.get",
          { wantedId: id },
          {
            decode: (raw) => WantedViewSchema.parse(raw),
          },
        );
        const objectPaths = data.media.map((item) => item.objectPath);
        this.setData(
          paintCard("want", {
            title: data.title,
            description: data.description,
            price: data.maxPrice,
            categoryName: data.categoryName,
            campusName:
              data.campusCode === "north" ? "北校区" : data.campusCode === "south" ? "南校区" : "",
            meetupNote: data.meetupNote || "",
            meetupSpotName: null,
            images: objectPaths.map((path) => displayUrlFor(path)).filter(Boolean),
            wantedId: data.wantedId,
            ownerProfileId: data.ownerProfileId,
            version: data.version,
            isOwner: data.isOwner,
            status: data.status,
          }),
        );
        void this.resolveImages(objectPaths);
        return;
      }
      if (!LISTING_ID_PATTERN.test(id)) {
        this.setData({ missing: true });
        return;
      }
      const data = await api.request(
        "listing.get",
        { listingId: id },
        {
          decode: (raw) => ListingPublicViewSchema.parse(raw),
        },
      );
      const objectPaths = data.media.map((item) => item.objectPath);
      this.setData(
        paintCard("sell", {
          title: data.title,
          description: data.description,
          price: data.price,
          categoryName: data.categoryName,
          campusName: data.campusName,
          meetupNote: data.meetupNote || "",
          meetupSpotName: data.meetupSpotName,
          images: objectPaths.map((path) => displayUrlFor(path)).filter(Boolean),
          listingId: data.listingId,
          ownerProfileId: data.ownerProfileId,
          version: data.version,
          isOwner: data.isOwner,
          isFavorited: data.isFavorited,
          status: data.status,
        }),
        () => {
          if (!data.isOwner) {
            void recordListingView({
              listingId: data.listingId,
              source: this.data.viewSource,
              ...(this.data.viewSource === "search" && this.data.searchQuery
                ? { query: this.data.searchQuery }
                : {}),
            }).catch(() => undefined);
          }
        },
      );
      void this.resolveImages(objectPaths);
    } catch {
      this.setData({ missing: true });
    }
  },
  async resolveImages(objectPaths: string[]) {
    const images = await resolveTempFileUrlMap(objectPaths, wx.cloud);
    if (!images.size) return;
    this.setData({
      images: objectPaths.map((path) => displayUrlFor(path, images)).filter(Boolean),
    });
  },
  onPreviewImage(event: WechatMiniprogram.TouchEvent) {
    const urls = (this.data.images || []).filter(Boolean);
    if (!urls.length) return;
    const index = Number(event.currentTarget.dataset.index);
    const current = Number.isFinite(index) && urls[index] ? urls[index] : urls[0];
    wx.previewImage({ current, urls });
  },
  onOpenOwner() {
    const url = profileOverviewRoute(this.data.ownerProfileId);
    if (url) wx.navigateTo({ url });
  },
  async onRemove() {
    if (!this.data.canRemove || this.data.removing) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "下架这条闲置？",
        content: "下架后广场里看不到，仍可在「已结束」里查看。",
        confirmText: "下架",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    this.setData({ removing: true });
    try {
      const data = await removeListing(this.data.listingId, this.data.version);
      this.setData({
        canRemove: false,
        removing: false,
        isOwner: true,
        version: data.version,
        statusLabel: listingStatusLabel(data.status),
      });
      wx.showToast({ title: "已下架", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ removing: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  async onChat() {
    if (!this.data.canChat || this.data.chatting) return;
    this.setData({ chatting: true });
    try {
      const context =
        this.data.plaza === "want"
          ? await openChatContext({ wantedId: this.data.wantedId })
          : await openChatContext({ listingId: this.data.listingId });
      this.setData({ chatting: false });
      wx.navigateTo({ url: `/pages/chat/index?contextId=${context.contextId}` });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ chatting: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  async onFavorite() {
    if (!this.data.canFavorite || this.data.favoriteBusy) return;
    const previous = this.data.isFavorited;
    const next = !previous;
    this.setData({ isFavorited: next, favoriteBusy: true });
    try {
      const favorited = await setFavorite(this.data.listingId, next);
      this.setData({ isFavorited: favorited, favoriteBusy: false });
      wx.showToast({ title: favorited ? "已收藏" : "已取消收藏", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ isFavorited: previous, favoriteBusy: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  async onHideRecommendation() {
    if (!this.data.canHide || this.data.hideBusy) return;
    const targetId = this.data.plaza === "want" ? this.data.wantedId : this.data.listingId;
    if (!targetId) return;
    this.setData({ hideBusy: true });
    try {
      await hideRecommendation(this.data.plaza, targetId);
      wx.showToast({ title: "已减少类似内容", icon: "none" });
      setTimeout(() => wx.navigateBack(), 250);
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ hideBusy: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
  onReport() {
    const targetType = this.data.plaza === "want" ? "wanted" : "listing";
    const targetId = this.data.plaza === "want" ? this.data.wantedId : this.data.listingId;
    if (!targetId) return;
    wx.navigateTo({
      url: `/pages/report/index?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`,
    });
  },
});
