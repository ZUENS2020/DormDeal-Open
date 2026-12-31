const crypto = require("crypto");
const cloud = require("wx-server-sdk");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function hmacOpenid(openid) {
  const secret = process.env.PROBE_OPENID_HMAC_SECRET;
  if (!secret) {
    throw new Error("PROBE_OPENID_HMAC_SECRET missing");
  }
  return crypto.createHmac("sha256", secret).update(openid, "utf8").digest("hex");
}

function requestIdFrom(event, context) {
  if (context && typeof context.request_id === "string" && context.request_id) {
    return context.request_id;
  }
  if (event && typeof event.requestId === "string" && event.requestId) {
    return event.requestId;
  }
  return "";
}

exports.main = async (event, context) => {
  const requestId = requestIdFrom(event, context);

  try {
    const wxContext = cloud.getWXContext();
    const openid = wxContext && wxContext.OPENID;

    if (!openid) {
      return {
        code: 2,
        message: "no_openid",
        data: {
          requestId,
          hint: "bind mini program AppID next week, then call via wx.cloud.callFunction",
        },
      };
    }

    const openidHmac = hmacOpenid(openid);

    return {
      code: 0,
      message: "ok",
      data: {
        requestId,
        identityHmacPrefix: openidHmac.slice(0, 16),
        persisted: false,
        note: "MySQL upsert waits for AppID + HMAC secret env",
      },
    };
  } catch (error) {
    return {
      code: -1,
      message: error instanceof Error ? error.message : "probe_failed",
      data: { requestId },
    };
  }
};
