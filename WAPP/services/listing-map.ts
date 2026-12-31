import { coerceMoneyText } from "@dormdeal/contracts";
import { ApiError } from "./api/errors";
import type { LocalDraft, LocalMedia } from "../stores/listing-draft";
import { fileIDFromObjectPath } from "./cloud-file";

export function asPriceText(value: unknown): string {
  return coerceMoneyText(value) ?? "";
}

export function mergeListingMedia(remote: unknown, localMedia: LocalMedia[]): LocalMedia[] {
  if (!Array.isArray(remote) || remote.length === 0) return localMedia;
  const localById = new Map(localMedia.map((item) => [item.mediaId, item]));
  const seen = new Set<string>();
  const fromRemote: LocalMedia[] = [];
  for (const item of remote) {
    if (!item || typeof item !== "object" || !("mediaId" in item)) continue;
    const mediaId = String((item as { mediaId: unknown }).mediaId);
    if (!mediaId) continue;
    seen.add(mediaId);
    const existing = localById.get(mediaId);
    const objectPath = "objectPath" in item && typeof item.objectPath === "string" ? item.objectPath : "";
    fromRemote.push({
      mediaId,
      path: existing?.path || (objectPath ? fileIDFromObjectPath(objectPath) : ""),
      progress: existing?.progress ?? 100,
      status: existing?.status ?? "uploaded",
    });
  }
  return [...fromRemote, ...localMedia.filter((item) => !seen.has(item.mediaId))];
}

export function toLocal(data: unknown, localMedia: LocalMedia[] = []): LocalDraft {
  if (!data || typeof data !== "object" || !("listingId" in data)) {
    throw new ApiError("INVALID_RESPONSE");
  }
  const row = data as Record<string, unknown>;
  return {
    listingId: String(row.listingId),
    version: typeof row.version === "number" ? row.version : 1,
    title: String(row.title ?? ""),
    description: String(row.description ?? ""),
    categoryId: typeof row.categoryId === "string" ? row.categoryId : null,
    categoryName: typeof row.categoryName === "string" ? row.categoryName : null,
    price: asPriceText(row.price),
    condition: String(row.condition ?? "八成新"),
    campusCode: row.campusCode === "south" || row.campusCode === "north" ? row.campusCode : null,
    meetupSpotId: typeof row.meetupSpotId === "string" ? row.meetupSpotId : null,
    meetupNote: typeof row.meetupNote === "string" ? row.meetupNote : "",
    status: String(row.status ?? "draft"),
    feedback: String(row.feedback ?? "none"),
    feedbackMessage: typeof row.feedbackMessage === "string" ? row.feedbackMessage : null,
    media: mergeListingMedia(row.media, localMedia),
    updatedAt: Date.now(),
  };
}

export function listingStatusLabel(status: string, feedback?: string | null): string {
  if (status === "active") return "在售";
  if (status === "reserved") return "已保留";
  if (status === "moderation_pending") {
    return feedback === "manual_review" ? "人工复核中" : "审核中";
  }
  if (status === "draft" || status === "awaiting_confirmation" || status === "ai_processing") return "草稿";
  if (status === "needs_edit") return "需修改";
  if (status === "sold") return "已卖出";
  if (status === "removed") return "已下架";
  if (status === "expired") return "已过期";
  if (status === "blocked") return "已封禁";
  return status;
}

export function wantedStatusLabel(status: string): string {
  if (status === "active") return "求购中";
  if (status === "reserved") return "已锁定";
  if (status === "draft" || status === "parsing" || status === "awaiting_confirmation") return "草稿";
  if (status === "needs_edit") return "需修改";
  if (status === "fulfilled") return "已找到";
  if (status === "cancelled") return "已关闭";
  if (status === "expired") return "已过期";
  if (status === "blocked") return "已封禁";
  return status;
}

export function isOpenDraftStatus(status: string): boolean {
  return status === "draft" || status === "needs_edit" || status === "awaiting_confirmation" || status === "ai_processing";
}
