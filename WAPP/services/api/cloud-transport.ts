import type { MiniappRequest } from "@dormdeal/contracts";

import { MINIAPP_FUNCTION } from "../env";
import type { Transport } from "./client";
import { ApiError } from "./errors";

export type CloudCall = {
  callFunction: (options: { name: string; data: MiniappRequest }) => Promise<{ result?: unknown }>;
};

export function createCloudTransport(cloud: CloudCall): Transport {
  return async (request) => {
    try {
      const response = await cloud.callFunction({
        name: MINIAPP_FUNCTION,
        data: request,
      });
      if (response.result === undefined) throw new ApiError("INVALID_RESPONSE", request.requestId);
      return response.result;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw new ApiError("NETWORK", request.requestId);
    }
  };
}
