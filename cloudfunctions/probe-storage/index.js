const tcb = require("@cloudbase/node-sdk");

const ENV_ID = "dormdeal-example-env";
const CLOUD_PATH = "probe/fn-smoke.txt";

exports.main = async () => {
  const started = Date.now();
  const body = Buffer.from("dormdeal-storage-probe\n", "utf8");

  try {
    const app = tcb.init({ env: ENV_ID });
    const upload = await app.uploadFile({
      cloudPath: CLOUD_PATH,
      fileContent: body,
    });

    const fileID = upload && (upload.fileID || upload.fileId);
    let tempFileURL = "";
    if (fileID && typeof app.getTempFileURL === "function") {
      const urls = await app.getTempFileURL({ fileList: [fileID] });
      const first =
        urls && Array.isArray(urls.fileList) ? urls.fileList[0] : null;
      tempFileURL = first && first.tempFileURL ? first.tempFileURL : "";
    }

    return {
      code: 0,
      message: "ok",
      data: {
        latencyMs: Date.now() - started,
        cloudPath: CLOUD_PATH,
        fileID: fileID || "",
        byteLength: body.length,
        hasTempUrl: Boolean(tempFileURL),
      },
    };
  } catch (error) {
    return {
      code: -1,
      message: error instanceof Error ? error.message : "probe_storage_failed",
      data: { latencyMs: Date.now() - started, cloudPath: CLOUD_PATH },
    };
  }
};
