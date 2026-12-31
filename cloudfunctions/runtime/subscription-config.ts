import {
  SubscriptionTemplateListSchema,
  SubscriptionStateSchema,
  type SubscriptionTemplate,
} from "@dormdeal/contracts";
import { parseAes256GcmKey } from "@dormdeal/shared";
export type { SubscriptionTemplate } from "@dormdeal/contracts";

export type SubscriptionConfig = {
  templates: SubscriptionTemplate[];
  key: Buffer | null;
  state: "developer" | "trial" | "formal";
};
export function subscriptionConfig(env: NodeJS.ProcessEnv = process.env): SubscriptionConfig {
  if (!env.WECHAT_SUBSCRIPTION_TEMPLATES || !env.WECHAT_SUBSCRIPTION_ENCRYPTION_KEY)
    return { templates: [], key: null, state: "trial" };
  const templates = SubscriptionTemplateListSchema.parse(
    JSON.parse(env.WECHAT_SUBSCRIPTION_TEMPLATES),
  );
  if (new Set(templates.map((t) => t.kind)).size !== templates.length)
    throw new Error("subscription_duplicate_kind");
  if (templates.some((t) => Object.keys(t.fields).length === 0))
    throw new Error("subscription_fields_required");
  const state = SubscriptionStateSchema.parse(env.WECHAT_SUBSCRIPTION_STATE ?? "trial");
  return { templates, key: parseAes256GcmKey(env.WECHAT_SUBSCRIPTION_ENCRYPTION_KEY), state };
}
export function subscriptionPage(target: { type: string; id: string | null }): string {
  const id = encodeURIComponent(target.id ?? "");
  if (target.type === "deal" && /^deal_[0-9A-HJKMNP-TV-Z]{26}$/.test(target.id ?? ""))
    return `pages/deal/index?dealId=${id}`;
  if (target.type === "chat" && /^imc_[0-9A-HJKMNP-TV-Z]{26}$/.test(target.id ?? ""))
    return `pages/chat/index?contextId=${id}`;
  if (target.type === "listing" && /^lst_[0-9A-HJKMNP-TV-Z]{26}$/.test(target.id ?? ""))
    return `pages/listing-detail/index?id=${id}&plaza=sell`;
  if (target.type === "wanted" && /^wnt_[0-9A-HJKMNP-TV-Z]{26}$/.test(target.id ?? ""))
    return `pages/listing-detail/index?id=${id}&plaza=want`;
  // Notifications resolves appeal/deal targets with current ownership and version.
  return "pages/notifications/index";
}
export function subscriptionFields(template: SubscriptionTemplate, title: string, now: number) {
  const result: Record<string, { value: string }> = {};
  const time = new Date(now + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ");
  for (const [field, source] of Object.entries(template.fields)) {
    const value = source === "time" ? time : source === "hint" ? "打开小程序查看" : title;
    // WeChat phrase keywords permit at most 5 characters, thing keywords 20.
    result[field] = {
      value: field.startsWith("phrase")
        ? [...value].slice(0, 5).join("")
        : field.startsWith("date")
          ? time.slice(0, 10)
          : [...value].slice(0, 20).join(""),
    };
  }
  return result;
}
