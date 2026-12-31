import { CLOUDBASE_ENV_ID, COS_BUCKET } from "./env";

export type CloudUrlResolver = {
  getTempFileURL: (options: { fileList: string[] }) => Promise<{
    fileList?: Array<{ fileID?: string; tempFileURL?: string; status?: number }>;
  }>;
};

export type CloudUploadResult = { fileID: string; statusCode?: number };

export type CloudFileClient = {
  uploadFile: (options: {
    cloudPath: string;
    filePath: string;
    success?: (res: CloudUploadResult) => void;
    fail?: (err?: unknown) => void;
  }) => unknown;
};

const TEMP_URL_TTL_MS = 10 * 60_000;
const TEMP_URL_CACHE_LIMIT = 256;
const tempUrlCache = new Map<string, { url: string; expiresAt: number }>();

function cachedTempUrl(path: string, now: number): string | undefined {
  const hit = tempUrlCache.get(path);
  if (!hit) return undefined;
  if (hit.expiresAt <= now) {
    tempUrlCache.delete(path);
    return undefined;
  }
  return hit.url;
}

function cacheTempUrl(path: string, url: string, now: number): void {
  tempUrlCache.delete(path);
  tempUrlCache.set(path, { url, expiresAt: now + TEMP_URL_TTL_MS });
  while (tempUrlCache.size > TEMP_URL_CACHE_LIMIT) {
    const oldest = tempUrlCache.keys().next().value as string | undefined;
    if (!oldest) break;
    tempUrlCache.delete(oldest);
  }
}

export function fileIDFromObjectPath(objectPath: string): string {
  if (objectPath.startsWith("cloud://")) return objectPath;
  return `cloud://${CLOUDBASE_ENV_ID}.${COS_BUCKET}/${objectPath.replace(/^\//, "")}`;
}

export function displayUrlFor(
  objectPath: string | null | undefined,
  urls: Map<string, string> = new Map(),
): string {
  if (!objectPath) return "";
  return urls.get(objectPath) || fileIDFromObjectPath(objectPath);
}

export async function resolveTempFileUrlMap(
  objectPaths: Array<string | null | undefined>,
  cloud: CloudUrlResolver,
): Promise<Map<string, string>> {
  const unique = [...new Set(objectPaths.filter((path): path is string => Boolean(path)))];
  const urls = new Map<string, string>();
  if (!unique.length) return urls;
  const now = Date.now();
  const unresolved = unique.filter((path) => {
    const cached = cachedTempUrl(path, now);
    if (cached) urls.set(path, cached);
    return !cached;
  });
  if (!unresolved.length) return urls;
  try {
    const fileList = unresolved.map(fileIDFromObjectPath);
    const result = await cloud.getTempFileURL({ fileList });
    for (const [index, row] of (result.fileList || []).entries()) {
      if (!row?.tempFileURL) continue;
      const matched = unresolved.find((item) => fileIDFromObjectPath(item) === row.fileID) ?? unresolved[index];
      if (matched) {
        urls.set(matched, row.tempFileURL);
        cacheTempUrl(matched, row.tempFileURL, now);
      }
    }
  } catch {
    return urls;
  }
  return urls;
}

export function uploadToCloud(
  cloud: CloudFileClient,
  options: { cloudPath: string; filePath: string },
): Promise<CloudUploadResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    const fail = () => finish(() => reject(new Error("upload_failed")));
    try {
      const task = cloud.uploadFile({
        cloudPath: options.cloudPath,
        filePath: options.filePath,
        success: (res) => {
          if (res?.fileID) finish(() => resolve(res));
          else fail();
        },
        fail,
      });
      if (task && typeof task === "object" && "fileID" in task && (task as CloudUploadResult).fileID) {
        finish(() => resolve(task as CloudUploadResult));
        return;
      }
      if (task && typeof (task as Promise<CloudUploadResult>).then === "function") {
        Promise.resolve(task as Promise<CloudUploadResult>).then((res) => {
          if (res?.fileID) finish(() => resolve(res));
          else fail();
        }, fail);
      }
    } catch {
      fail();
    }
  });
}
