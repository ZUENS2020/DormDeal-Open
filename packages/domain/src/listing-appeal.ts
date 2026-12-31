import {
  ListingAppealCreateInputSchema,
  type ListingAppealCreateInput,
  type ListingAppealCreateResult,
} from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import type { ListingStore } from "./listing.js";

export type ListingAppealRecord = {
  appealId: string;
  listingId: string;
  profileId: string;
  reason: string;
  detail: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
};

export type ListingAppealStore = {
  findPending(listingId: string): Promise<ListingAppealRecord | null>;
  insert(input: {
    appealId: string;
    listingId: string;
    profileId: string;
    reason: string;
    detail: string;
  }): Promise<void>;
  resolvePending(input: {
    listingId: string;
    status: "approved" | "rejected";
    decidedBy: string;
    decisionReason: string;
    now: number;
  }): Promise<void>;
};

export class MemoryListingAppealStore implements ListingAppealStore {
  readonly items: ListingAppealRecord[] = [];

  async findPending(listingId: string) {
    return this.items.find((item) => item.listingId === listingId && item.status === "pending") ?? null;
  }

  async insert(input: {
    appealId: string;
    listingId: string;
    profileId: string;
    reason: string;
    detail: string;
  }) {
    this.items.push({
      ...input,
      status: "pending",
      createdAt: Date.now(),
    });
  }

  async resolvePending(input: {
    listingId: string;
    status: "approved" | "rejected";
    decidedBy: string;
    decisionReason: string;
    now: number;
  }) {
    void input.decidedBy;
    void input.decisionReason;
    void input.now;
    for (const item of this.items) {
      if (item.listingId === input.listingId && item.status === "pending") {
        item.status = input.status;
      }
    }
  }
}

export type ListingAppealResult =
  | { ok: true; data: ListingAppealCreateResult }
  | { ok: false; code: "INVALID_INPUT" | "RESOURCE_NOT_FOUND" | "FORBIDDEN" | "INVALID_STATE" | "CONFLICT" };

export async function createListingAppeal(input: {
  actorId: string;
  request: unknown;
  listings: ListingStore;
  appeals: ListingAppealStore;
  now: number;
  requestId: string;
  nextId?: () => string;
}): Promise<ListingAppealResult> {
  const parsed = ListingAppealCreateInputSchema.safeParse(input.request);
  if (!parsed.success) return { ok: false, code: "INVALID_INPUT" };
  const body: ListingAppealCreateInput = parsed.data;
  const snapshot = await input.listings.get(body.listingId);
  if (!snapshot) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  if (snapshot.sellerId !== input.actorId) return { ok: false, code: "FORBIDDEN" };
  if (snapshot.status !== "needs_edit" && snapshot.status !== "blocked") {
    return { ok: false, code: "INVALID_STATE" };
  }
  if (snapshot.version !== body.expectedVersion) return { ok: false, code: "CONFLICT" };

  const existing = await input.appeals.findPending(body.listingId);
  if (existing) {
    return {
      ok: true,
      data: {
        appealId: existing.appealId,
        status: "pending",
        listingStatus: "moderation_pending",
        deduplicated: true,
      },
    };
  }

  const appealId = (input.nextId ?? (() => newId("apl_")))();
  await input.appeals.insert({
    appealId,
    listingId: body.listingId,
    profileId: input.actorId,
    reason: body.reason,
    detail: body.detail,
  });

  const saved = await input.listings.save({
    ...snapshot,
    status: "moderation_pending",
    feedback: "manual_review",
    feedbackMessage: "申诉已提交，等待人工复核",
    updatedAt: input.now,
    version: snapshot.version + 1,
  });
  if (!saved) return { ok: false, code: "CONFLICT" };

  await input.listings.appendStatusHistory({
    id: newId("lsh_"),
    listingId: snapshot.listingId,
    fromStatus: snapshot.status,
    toStatus: "moderation_pending",
    actorId: input.actorId,
    reason: `appeal:${body.reason}`,
    requestId: input.requestId,
  });

  return {
    ok: true,
    data: {
      appealId,
      status: "pending",
      listingStatus: "moderation_pending",
      deduplicated: false,
    },
  };
}
