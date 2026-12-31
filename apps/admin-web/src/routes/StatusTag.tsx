import { Tag } from "antd";

export function StatusTag({ value }: { value: string }) {
  const color =
    value === "active" ||
    value === "approved" ||
    value === "resolved" ||
    value === "passed" ||
    value === "verified" ||
    value === "done"
      ? "green"
      : value === "pending" ||
          value === "moderation_pending" ||
          value === "manual_review" ||
          value === "queued" ||
          value === "reviewing" ||
          value === "processing" ||
          value === "retry_wait"
        ? "gold"
        : value === "blocked" ||
            value === "rejected" ||
            value === "dead_letter" ||
            value === "failed" ||
            value === "deleted"
          ? "red"
          : "default";
  return <Tag color={color}>{value || "-"}</Tag>;
}
