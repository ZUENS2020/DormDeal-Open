import { createApiClient } from "./api/client";
import { createCloudTransport } from "./api/cloud-transport";
import { createNetworkStore } from "../stores/network";
import { createSessionStore, createWxSessionCache, projectSession } from "../stores/session";

export const network = createNetworkStore(wx);
export const api = createApiClient({
  transport: createCloudTransport({
    callFunction: (options) =>
      wx.cloud.callFunction({
        name: options.name,
        data: options.data,
      }) as Promise<{ result?: unknown }>,
  }),
  isOffline: () => network.getState() === "offline",
  timeoutMs: 15000,
});
export const session = createSessionStore(
  () => api.request("session.bootstrap", {}, { decode: projectSession }),
  createWxSessionCache(wx),
);
