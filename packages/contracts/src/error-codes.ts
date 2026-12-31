export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "ACCOUNT_BLOCKED",
  "CAMPUS_REQUIRED",
  "CAMPUS_IDENTITY_TAKEN",
  "CAMPUS_UNBIND_MISMATCH",
  "FORBIDDEN",
  "RESOURCE_NOT_FOUND",
  "INVALID_STATE",
  "CONFLICT",
  "RATE_LIMITED",
  "NOT_IMPLEMENTED",
  "INVALID_INPUT",
  "INTERNAL",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_CODE_SET = new Set<string>(ERROR_CODES);

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHENTICATED: "请先登录",
  ACCOUNT_BLOCKED: "账号已被限制，无法继续操作",
  CAMPUS_REQUIRED: "需要完成校园认证后才能执行该操作",
  CAMPUS_IDENTITY_TAKEN: "该学号或工号已绑定其他微信，请先在原微信解绑",
  CAMPUS_UNBIND_MISMATCH: "登录的校园账号与当前绑定不一致，无法解绑",
  FORBIDDEN: "没有权限执行该操作",
  RESOURCE_NOT_FOUND: "资源不存在",
  INVALID_STATE: "当前状态不允许该操作",
  CONFLICT: "发生版本或资源冲突，请刷新后重试",
  RATE_LIMITED: "操作过于频繁，请稍后再试",
  NOT_IMPLEMENTED: "该能力尚未开放",
  INVALID_INPUT: "请求参数不合法",
  INTERNAL: "服务暂时不可用",
};

export function isErrorCode(value: string): value is ErrorCode {
  return ERROR_CODE_SET.has(value);
}
