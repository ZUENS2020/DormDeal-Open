import type { SubscriptionUpdateInput, SubscriptionView, ErrorCode } from "@dormdeal/contracts";
export interface SubscriptionService {
  view(profileId: string): Promise<SubscriptionView>;
  update(
    profileId: string,
    openid: string,
    input: SubscriptionUpdateInput,
  ): Promise<{ ok: true } | { ok: false; code: ErrorCode }>;
}
