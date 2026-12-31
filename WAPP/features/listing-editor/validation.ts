import type { LocalMedia } from "../../stores/listing-draft";

export function hasUploadedMedia(media: LocalMedia[]): boolean {
  return media.some((item) => item.status === "uploaded");
}

export function mediaGateMessage(media: LocalMedia[]): string {
  if (media.some((item) => item.status === "uploading")) return "照片还在上传，请稍候";
  if (media.some((item) => item.status === "failed")) return "有照片上传失败，点格子重试";
  if (!hasUploadedMedia(media)) return "至少上传一张照片才能继续";
  return "";
}

export function priceMessage(price: string): string {
  if (!price || !/^\d+(?:\.\d{1,2})?$/.test(price) || Number(price) <= 0) {
    return "价格需要是有效金额";
  }
  return "";
}

export function titleMessage(title: string): string {
  return title.trim() ? "" : "请填写标题";
}
