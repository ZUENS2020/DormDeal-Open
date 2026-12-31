import cloud from "wx-server-sdk";
import type { StorageAdapter } from "@dormdeal/domain";

const DEFAULT_BUCKET = "dormdeal-example-bucket-0000000000";

/** Canonical CloudBase fileID: cloud://{envId}.{cosBucket}/{objectPath} */
export function cloudFileIdFor(objectPath: string, env: NodeJS.ProcessEnv = process.env): string {
  const envId = env.CLOUDBASE_ENV_ID?.trim() || "dormdeal-example-env";
  const bucket = env.TCB_COS_BUCKET?.trim() || DEFAULT_BUCKET;
  return `cloud://${envId}.${bucket}/${objectPath.replace(/^\//, "")}`;
}

function fileIDFor(objectPath: string): string {
  return cloudFileIdFor(objectPath);
}

export class CloudFileStorageAdapter implements StorageAdapter {
  async exists(objectPath: string): Promise<boolean> {
    const fileID = fileIDFor(objectPath);
    try {
      const result = await cloud.getTempFileURL({ fileList: [fileID] });
      const first = result.fileList?.[0];
      return Boolean(first && (first.status === 0 || first.tempFileURL));
    } catch {
      return false;
    }
  }

  async put(): Promise<void> {
    // Client uploads with wx.cloud.uploadFile; completeUpload only checks exists().
  }

  async copy(fromPath: string, toPath: string): Promise<void> {
    const downloaded = await cloud.downloadFile({ fileID: fileIDFor(fromPath) });
    const content = (downloaded as { fileContent?: Buffer }).fileContent;
    if (!content) throw new Error("object_missing");
    await cloud.uploadFile({ cloudPath: toPath.replace(/^\//, ""), fileContent: content });
  }

  async tempUrl(objectPath: string): Promise<string | null> {
    const fileID = fileIDFor(objectPath);
    try {
      const downloaded = await cloud.downloadFile({ fileID });
      const content = (downloaded as { fileContent?: Buffer }).fileContent;
      if (content && content.length > 0 && content.length <= 4 * 1024 * 1024) {
        const lower = objectPath.toLowerCase();
        const mime = lower.endsWith(".png")
          ? "image/png"
          : lower.endsWith(".webp")
            ? "image/webp"
            : "image/jpeg";
        return `data:${mime};base64,${content.toString("base64")}`;
      }
    } catch {
      // fall through to HTTPS temp URL
    }
    try {
      const result = await cloud.getTempFileURL({ fileList: [fileID] });
      const first = result.fileList?.[0];
      return first?.tempFileURL || null;
    } catch {
      return null;
    }
  }
}
