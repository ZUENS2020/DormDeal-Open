import { z } from "zod";

export const DOMAIN_EVENT_SCHEMA_VERSION = 1 as const;

export const DomainEventEnvelopeSchema = z.object({
  event_id: z.string().min(1),
  occurred_at: z.string().min(1),
  aggregate_id: z.string().min(1),
  actor_id: z.string().min(1),
  request_id: z.string().min(1),
  schema_version: z.number().int().positive(),
  event_type: z.string().min(1),
  payload: z.unknown().optional(),
});

export type DomainEventEnvelope = z.infer<typeof DomainEventEnvelopeSchema>;

export const DOMAIN_EVENT_TYPES = [
  "profile.created",
  "campus_verification.submitted",
  "campus_verification.approved",
  "campus_verification.rejected",
  "campus_verification.expired",
  "campus_verification.unbound",
  "listing.ai_requested",
  "listing.confirmed",
  "listing.moderation_requested",
  "listing.activated",
  "listing.reserved",
  "listing.sold",
  "listing.removed",
  "listing.blocked",
  "wanted.activated",
  "wanted.fulfilled",
  "wanted.expired",
  "match.created",
  "match.hidden",
  "match.contacted",
  "match.converted",
  "offer.created",
  "offer.countered",
  "offer.accepted",
  "offer.rejected",
  "offer.withdrawn",
  "offer.expired",
  "deal.reserved",
  "deal.meeting",
  "deal.completed",
  "deal.cancelled",
  "deal.disputed",
  "report.created",
  "report.resolved",
  "notification.requested",
  "chat.message.created",
  "recommendation.profile.dirty",
] as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];
