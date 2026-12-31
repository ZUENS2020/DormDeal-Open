import { MediaUploadSessionViewSchema } from "@dormdeal/contracts";

import { api } from "./runtime";
import { ApiError } from "./api/errors";
import { uploadToCloud, type CloudFileClient } from "./cloud-file";

export type CloudFileUploader = CloudFileClient;

function mimeOf(path: string): "image/jpeg" | "image/png" | "image/webp" {
  const lower = path.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

export async function uploadDraftImage(input: {
  listingId: string;
  filePath: string;
  byteSize: number;
  uploader: CloudFileUploader;
}): Promise<{ mediaId: string; cloudPath: string; fileID: string }> {
  const session = await api.request(
    "media.uploadSession.create",
    {
      listingId: input.listingId,
      mime: mimeOf(input.filePath),
      byteSize: input.byteSize,
    },
    { decode: (data) => MediaUploadSessionViewSchema.parse(data) },
  );
  const uploaded = await uploadToCloud(input.uploader, {
    cloudPath: session.cloudPath,
    filePath: input.filePath,
  }).catch(() => {
    throw new ApiError("NETWORK");
  });
  await api.request("media.upload.complete", { sessionId: session.sessionId }, { decode: () => true });
  return { mediaId: session.mediaId, cloudPath: session.cloudPath, fileID: uploaded.fileID };
}

export async function uploadWantedImage(input: {
  profileId: string;
  wantedId: string;
  mediaId: string;
  filePath: string;
  uploader: CloudFileUploader;
}): Promise<string> {
  const mime = mimeOf(input.filePath);
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const cloudPath = `listing-drafts/${input.profileId}/${input.wantedId}/${input.mediaId}.${ext}`;
  await uploadToCloud(input.uploader, {
    cloudPath,
    filePath: input.filePath,
  }).catch(() => {
    throw new ApiError("NETWORK");
  });
  return cloudPath;
}

function extensionOf(fileName: string, mimeHint?: string): string {
  const fromName = fileName.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{1,8}$/.test(fromName)) return fromName;
  if (mimeHint?.includes("png")) return "png";
  if (mimeHint?.includes("webp")) return "webp";
  if (mimeHint?.includes("jpeg") || mimeHint?.includes("jpg")) return "jpg";
  if (mimeHint?.includes("pdf")) return "pdf";
  return "bin";
}

/** Direct cloud upload under chat/{contextId}/ — BFF validates the path prefix on send. */
export async function uploadChatMedia(input: {
  contextId: string;
  clientMessageId: string;
  filePath: string;
  fileName: string;
  mime?: string;
  uploader: CloudFileUploader;
}): Promise<{ cloudPath: string; fileID: string; mime: string }> {
  const mime = input.mime || mimeOf(input.filePath);
  const ext = extensionOf(input.fileName || input.filePath, mime);
  const cloudPath = `chat/${input.contextId}/${input.clientMessageId}.${ext}`;
  const uploaded = await uploadToCloud(input.uploader, {
    cloudPath,
    filePath: input.filePath,
  }).catch(() => {
    throw new ApiError("NETWORK");
  });
  return { cloudPath, fileID: uploaded.fileID, mime };
}
