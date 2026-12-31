import { describe, expect, it, vi } from "vitest";

import { displayUrlFor, fileIDFromObjectPath, resolveTempFileUrlMap } from "../services/cloud-file";

describe("cloud file IDs", () => {
  it("builds a CloudBase fileID from an object path", () => {
    expect(fileIDFromObjectPath("listing-drafts/usr_a/lst_b/med.jpg")).toBe(
      "cloud://dormdeal-example-env.dormdeal-example-bucket-0000000000/listing-drafts/usr_a/lst_b/med.jpg",
    );
  });

  it("keeps an existing fileID unchanged", () => {
    const fileID = "cloud://dormdeal-example-env.bucket/already";
    expect(fileIDFromObjectPath(fileID)).toBe(fileID);
  });

  it("maps object paths to temp URLs", async () => {
    const fileID = fileIDFromObjectPath("listing-drafts/a.jpg");
    const urls = await resolveTempFileUrlMap(["listing-drafts/a.jpg", null], {
      getTempFileURL: vi.fn().mockResolvedValue({
        fileList: [{ fileID, tempFileURL: "https://tmp.example/a.jpg", status: 0 }],
      }),
    });
    expect(urls.get("listing-drafts/a.jpg")).toBe("https://tmp.example/a.jpg");
  });

  it("maps temp URLs by list order when fileID does not match", async () => {
    const urls = await resolveTempFileUrlMap(["listing-public/a.jpg"], {
      getTempFileURL: vi.fn().mockResolvedValue({
        fileList: [{ fileID: "cloud://other/a.jpg", tempFileURL: "https://tmp.example/public.jpg", status: 0 }],
      }),
    });
    expect(urls.get("listing-public/a.jpg")).toBe("https://tmp.example/public.jpg");
  });

  it("reuses cached temp URLs without another CloudBase request", async () => {
    const getTempFileURL = vi.fn().mockResolvedValue({
      fileList: [{
        fileID: fileIDFromObjectPath("listing-public/cached.jpg"),
        tempFileURL: "https://tmp.example/cached.jpg",
        status: 0,
      }],
    });
    const cloud = { getTempFileURL };
    await resolveTempFileUrlMap(["listing-public/cached.jpg"], cloud);
    const second = await resolveTempFileUrlMap(["listing-public/cached.jpg"], cloud);
    expect(second.get("listing-public/cached.jpg")).toBe("https://tmp.example/cached.jpg");
    expect(getTempFileURL).toHaveBeenCalledTimes(1);
  });

  it("falls back to a cloud fileID when no temp URL is ready", () => {
    expect(displayUrlFor("listing-public/a.jpg")).toBe(fileIDFromObjectPath("listing-public/a.jpg"));
    expect(displayUrlFor("listing-public/a.jpg", new Map([["listing-public/a.jpg", "https://tmp"]]))).toBe(
      "https://tmp",
    );
  });
});

describe("cloud upload", () => {
  it("resolves from a success callback", async () => {
    const { uploadToCloud } = await import("../services/cloud-file");
    await expect(
      uploadToCloud(
        {
          uploadFile: (options) => {
            options.success?.({ fileID: "cloud://ok" });
          },
        },
        { cloudPath: "listing-drafts/a.jpg", filePath: "wxfile://tmp/a.jpg" },
      ),
    ).resolves.toEqual({ fileID: "cloud://ok" });
  });

  it("resolves from a returned thenable", async () => {
    const { uploadToCloud } = await import("../services/cloud-file");
    await expect(
      uploadToCloud(
        {
          uploadFile: () => Promise.resolve({ fileID: "cloud://promise" }),
        },
        { cloudPath: "listing-drafts/a.jpg", filePath: "wxfile://tmp/a.jpg" },
      ),
    ).resolves.toEqual({ fileID: "cloud://promise" });
  });

  it("rejects when the callback reports failure", async () => {
    const { uploadToCloud } = await import("../services/cloud-file");
    await expect(
      uploadToCloud(
        {
          uploadFile: (options) => {
            options.fail?.({ errMsg: "cloud.uploadFile:fail" });
          },
        },
        { cloudPath: "listing-drafts/a.jpg", filePath: "wxfile://tmp/a.jpg" },
      ),
    ).rejects.toThrow("upload_failed");
  });
});
