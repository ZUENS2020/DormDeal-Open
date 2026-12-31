import type {
  DealCommandInput,
  DealDetailView,
  DealLifecycleStatus,
  ErrorCode,
} from "@dormdeal/contracts";

export type LifecycleDeal = {
  dealId: string;
  listingId: string;
  wantedId?: string | null;
  buyerId: string;
  sellerId: string;
  agreedPrice: string;
  status: DealLifecycleStatus;
  version: number;
  meetingTime: number | null;
  meetingPlace: string | null;
  buyerCompleted: boolean;
  sellerCompleted: boolean;
  expiresAt: number | null;
  lastCommandId: string;
};
export type DealLifecycleEvent = {
  id: string;
  dealId: string;
  listingId: string;
  wantedId?: string | null;
  buyerId: string;
  sellerId: string;
  actorId: string;
  type: string;
  fromStatus: string;
  toStatus: string;
  reason: string | null;
  createdAt: number;
  version: number;
  adminActorId?: string;
  requestId?: string;
};
export interface DealLifecycleStore {
  get(dealId: string): Promise<LifecycleDeal | null>;
  forContext(contextId: string, actorId: string): Promise<LifecycleDeal | null>;
  timeline(dealId: string): Promise<DealDetailView["timeline"]>;
  flush(dealId: string): Promise<void>;
  apply(
    before: LifecycleDeal,
    after: LifecycleDeal,
    event: DealLifecycleEvent,
    listingStatus: "reserved" | "active" | "sold",
  ): Promise<boolean>;
}
export type DealChange = {
  after: LifecycleDeal;
  type: string;
  listingStatus: "reserved" | "active" | "sold";
};
type Result<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };
const failure = (code: ErrorCode): { ok: false; code: ErrorCode } => ({ ok: false, code });
const live = (status: string) =>
  status === "accepted" || status === "reserved" || status === "meeting";

export function planDealLifecycle(input: {
  deal: LifecycleDeal;
  actorId: string;
  expectedVersion: number;
  now: number;
  command: DealCommandInput["command"] | "expire" | "resolve_cancel" | "resolve_complete";
  meetingTime?: string;
  meetingPlace?: string;
  reason?: string;
  admin?: boolean;
}): Result<DealChange> {
  const { deal, actorId, command, now } = input;
  const participant = actorId === deal.buyerId || actorId === deal.sellerId;
  if (!participant && !input.admin && command !== "expire") return failure("FORBIDDEN");
  if (input.expectedVersion !== deal.version) return failure("CONFLICT");
  const after = { ...deal, version: deal.version + 1 };
  let listingStatus: DealChange["listingStatus"] = "reserved";
  let type: string = command;
  if (command === "resolve_cancel" || command === "resolve_complete") {
    if (!input.admin) return failure("FORBIDDEN");
    if (deal.status !== "disputed") return failure("INVALID_STATE");
    after.status = command === "resolve_cancel" ? "cancelled" : "completed";
    listingStatus = command === "resolve_cancel" ? "active" : "sold";
    type = "dispute_resolved";
  } else {
    if (!live(deal.status)) return failure("INVALID_STATE");
    if (command !== "expire" && deal.expiresAt !== null && deal.expiresAt <= now)
      return failure("INVALID_STATE");
    if (command === "schedule") {
      const at = Date.parse(input.meetingTime ?? "");
      const place = input.meetingPlace?.trim() ?? "";
      if (
        !Number.isFinite(at) ||
        at <= now ||
        at > now + 30 * 86_400_000 ||
        !place ||
        place.length > 120
      )
        return failure("INVALID_INPUT");
      after.status = "meeting";
      after.meetingTime = at;
      after.meetingPlace = place;
      after.buyerCompleted = false;
      after.sellerCompleted = false;
      after.expiresAt = at + 48 * 3_600_000;
      type = "meeting";
    } else if (command === "complete") {
      if (deal.status !== "meeting") return failure("INVALID_STATE");
      if (
        (actorId === deal.buyerId && deal.buyerCompleted) ||
        (actorId === deal.sellerId && deal.sellerCompleted)
      ) {
        return { ok: true, data: { after: deal, type: "completion_confirmed", listingStatus } };
      }
      if (actorId === deal.buyerId) after.buyerCompleted = true;
      else after.sellerCompleted = true;
      type = "completion_confirmed";
      if (after.buyerCompleted && after.sellerCompleted) {
        after.status = "completed";
        listingStatus = "sold";
        type = "completed";
      }
    } else if (command === "cancel") {
      after.status = "cancelled";
      listingStatus = "active";
      type = "cancelled";
    } else if (command === "dispute") {
      after.status = "disputed";
      type = "disputed";
    } else {
      if (deal.expiresAt === null || deal.expiresAt > now) return failure("INVALID_STATE");
      after.status = "expired";
      listingStatus = "active";
      type = "expired";
    }
  }
  if (
    ["cancel", "dispute", "resolve_cancel", "resolve_complete"].includes(command) &&
    (input.reason?.trim().length ?? 0) < 8
  )
    return failure("INVALID_INPUT");
  return { ok: true, data: { after, type, listingStatus } };
}

export async function dealDetail(
  store: DealLifecycleStore,
  deal: LifecycleDeal,
  actorId: string,
): Promise<DealDetailView> {
  await store.flush(deal.dealId);
  return {
    dealId: deal.dealId,
    listingId: deal.listingId,
    agreedPrice: deal.agreedPrice,
    status: deal.status,
    version: deal.version,
    myRole: actorId === deal.buyerId ? "buyer" : "seller",
    meetingTime: deal.meetingTime,
    meetingPlace: deal.meetingPlace,
    buyerCompleted: deal.buyerCompleted,
    sellerCompleted: deal.sellerCompleted,
    expiresAt: deal.expiresAt,
    timeline: await store.timeline(deal.dealId),
  };
}

export async function executeDealCommand(input: {
  store: DealLifecycleStore;
  deal: LifecycleDeal;
  actorId: string;
  commandId: string;
  request: Pick<
    DealCommandInput,
    "command" | "expectedVersion" | "meetingTime" | "meetingPlace" | "reason"
  >;
  now: number;
  eventId: string;
}): Promise<Result<DealDetailView>> {
  const { store, deal, actorId, commandId, request, now } = input;
  if (actorId !== deal.buyerId && actorId !== deal.sellerId) return failure("FORBIDDEN");
  await store.flush(deal.dealId);
  if (deal.lastCommandId === commandId)
    return { ok: true, data: await dealDetail(store, deal, actorId) };
  const planned = planDealLifecycle({ deal, actorId, now, ...request });
  if (!planned.ok) return planned;
  if (planned.data.after === deal)
    return { ok: true, data: await dealDetail(store, deal, actorId) };
  const after = { ...planned.data.after, lastCommandId: commandId };
  const event: DealLifecycleEvent = {
    id: input.eventId,
    dealId: deal.dealId,
    listingId: deal.listingId,
    buyerId: deal.buyerId,
    sellerId: deal.sellerId,
    wantedId: deal.wantedId ?? null,
    actorId,
    type: planned.data.type,
    fromStatus: deal.status,
    toStatus: after.status,
    reason: request.reason?.trim() ?? null,
    createdAt: now,
    version: after.version,
  };
  if (!(await store.apply(deal, after, event, planned.data.listingStatus)))
    return failure("CONFLICT");
  return { ok: true, data: await dealDetail(store, after, actorId) };
}
