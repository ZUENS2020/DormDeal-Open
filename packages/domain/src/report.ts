import { ReportCreateInputSchema, type ReportCreateInput, type ReportCreateResult } from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

export type ReportStore = {
  findPending(reporterId: string, targetType: string, targetId: string): Promise<{ reportId: string } | null>;
  create(input: {
    reportId: string;
    reporterId: string;
    targetType: string;
    targetId: string;
    reason: string;
    detail: string | null;
  }): Promise<void>;
  targetExists(targetType: string, targetId: string): Promise<boolean>;
};

export class MemoryReportStore implements ReportStore {
  readonly rows: Array<{
    reportId: string;
    reporterId: string;
    targetType: string;
    targetId: string;
    reason: string;
    detail: string | null;
    status: "pending" | "reviewing" | "resolved" | "rejected";
  }> = [];
  existingTargets = new Set<string>();

  async findPending(reporterId: string, targetType: string, targetId: string) {
    const row = this.rows.find(
      (item) =>
        item.reporterId === reporterId &&
        item.targetType === targetType &&
        item.targetId === targetId &&
        item.status === "pending",
    );
    return row ? { reportId: row.reportId } : null;
  }

  async create(input: {
    reportId: string;
    reporterId: string;
    targetType: string;
    targetId: string;
    reason: string;
    detail: string | null;
  }) {
    this.rows.push({ ...input, status: "pending" });
  }

  async targetExists(targetType: string, targetId: string) {
    return this.existingTargets.has(`${targetType}:${targetId}`);
  }
}

export async function createReport(input: {
  reporterId: string;
  body: unknown;
  store: ReportStore;
  nextId?: () => string;
}): Promise<{ ok: true; data: ReportCreateResult } | { ok: false; code: "INVALID_INPUT" | "RESOURCE_NOT_FOUND" }> {
  const parsed = ReportCreateInputSchema.safeParse(input.body);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const request: ReportCreateInput = parsed.data;
  if (!(await input.store.targetExists(request.targetType, request.targetId))) {
    return { ok: false, code: "RESOURCE_NOT_FOUND" };
  }
  const existing = await input.store.findPending(input.reporterId, request.targetType, request.targetId);
  if (existing) {
    return { ok: true, data: { reportId: existing.reportId, status: "pending", deduplicated: true } };
  }
  const reportId = (input.nextId ?? (() => newId("rpt_")))();
  await input.store.create({
    reportId,
    reporterId: input.reporterId,
    targetType: request.targetType,
    targetId: request.targetId,
    reason: request.reason,
    detail: request.detail?.trim() ? request.detail.trim().slice(0, 500) : null,
  });
  return { ok: true, data: { reportId, status: "pending", deduplicated: false } };
}
