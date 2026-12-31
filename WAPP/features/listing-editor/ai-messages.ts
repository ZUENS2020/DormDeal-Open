export function aiExtractErrorMessage(code?: string): string {
  if (code === "AI_INVALID_RESULT") return "照片识别结果不完整，请换更清晰的照片后重试";
  if (code === "AI_MEDIA_UNAVAILABLE") return "照片暂时无法读取，请重新上传后重试";
  if (code === "AI_TIMEOUT" || code === "AI_EMPTY_RESPONSE") return "识别超时或无结果，请稍后再试";
  if (code === "AI_QUOTA_UNAVAILABLE") return "AI 额度暂不可用，请稍后再试";
  return "AI 提取失败，请检查照片后重试";
}
