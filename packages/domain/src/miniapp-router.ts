import {
  SubscriptionUpdateInputSchema,
  CatalogGetInputSchema,
  CampusIdsStartInputSchema,
  CampusVerificationGetInputSchema,
  IMPLEMENTED_MINIAPP_ACTIONS,
  ListingAiExtractAdoptSchema,
  ListingAiExtractRequestSchema,
  ListingDraftCreateInputSchema,
  ListingDraftGetInputSchema,
  ListingDraftUpdateInputSchema,
  ListingGetInputSchema,
  ListingMineInputSchema,
  ListingPublishInputSchema,
  ListingRemoveInputSchema,
  ListingSearchInputSchema,
  MediaUploadCompleteInputSchema,
  MediaUploadSessionCreateInputSchema,
  MeSnapshotInputSchema,
  NotificationListInputSchema,
  NotificationReadInputSchema,
  MINIAPP_ACTION_SET,
  PILOT_SCHOOL_CATALOG,
  PILOT_SCHOOL_ID,
  PILOT_SCHOOL_NAME,
  PUBLIC_MINIAPP_ACTIONS,
  ProfileGetInputSchema,
  ProfileOverviewGetInputSchema,
  ProfileUpdateInputSchema,
  WantedCreateInputSchema,
  WantedGetInputSchema,
  WantedMediaAttachInputSchema,
  WantedMineInputSchema,
  WantedSearchInputSchema,
  cloneSchoolCatalog,
  parseMiniappRequest,
  type MiniappAction,
  type MiniappRequest,
  type MiniappResponse,
  type SessionView,
} from "@dormdeal/contracts";
import { hmacSha256Hex, newId, sha256Hex } from "@dormdeal/shared";

import { MemoryIdempotencyStore } from "./idempotency.js";
import { createReport } from "./report.js";
import type { ReportStore } from "./report.js";
import { createListingAppeal } from "./listing-appeal.js";
import type { ListingAppealStore } from "./listing-appeal.js";
import { requestListingExtraction, toAiJobView, type AiJobRepository } from "./ai-extraction.js";
import {
  completeUpload,
  createListingDraft,
  createUploadSession,
  getListingDraft,
  getPublicListing,
  listMineListings,
  publishListing,
  removeListing,
  updateListingDraft,
  type ListingStore,
  type StorageAdapter,
} from "./listing.js";
import {
  createCampusHashEmbedder,
  listingToCard,
  wantedToCard,
  type Embedder,
  type EmbeddingStore,
} from "./embeddings.js";
import { searchListings, searchWanted } from "./search.js";
import {
  attachWantedMedia,
  createWanted,
  getWanted,
  listMineWanted,
  type WantedStore,
} from "./wanted.js";
import {
  evaluatePolicy,
  type AccountStatus,
  type ActorRole,
  type CampusStatus,
  type PolicyAction,
} from "./policy.js";
import { normalizeNickname, publicProfileView, type ProfileDirectory } from "./profiles.js";
import { domainFail, fail, ok } from "./response.js";
import {
  handleRecommendationAction,
  isRecommendationAction,
} from "./miniapp-router-recommendation.js";
import type { SchoolPlaceStore } from "./school-places.js";
import { startCampusIds, type CampusIdsStore } from "./campus-ids.js";
import { issueUserSig, type ImCredentials, type ImDealStore } from "./im-deal.js";
import type { RecommendationStore } from "./recommendation.js";
import { handleImDeal } from "./miniapp-router-im-deal.js";
import type { SubscriptionService } from "./subscriptions.js";
import { handleDealLifecycle } from "./miniapp-router-deal.js";
import type { DealLifecycleStore } from "./deal-lifecycle.js";
import { handleOffer } from "./miniapp-router-offer.js";
import type { OfferStore } from "./offers.js";
import { listNotifications, readNotifications, type NotificationStore } from "./notification.js";

export type WxIdentity = {
  openid?: string;
  appid?: string;
};

export type ActorSnapshot = {
  profileId: string;
  created?: boolean;
  accountStatus: AccountStatus;
  campusStatus: CampusStatus;
  role: ActorRole;
  nickname?: string | null;
  avatarPath?: string | null;
  schoolId?: string | null;
  schoolName?: string | null;
};

export type OpenidHmacLookup = {
  appid: string;
  openidHmac: string;
  hmacKeyVersion: string;
  hmacKeyFingerprint: string;
  previousOpenidHmac?: string;
  previousHmacKeyVersion?: string;
  previousHmacKeyFingerprint?: string;
};

export type ProfileLookup = {
  findOrCreateByOpenidHmac: (
    input: OpenidHmacLookup,
  ) => Promise<ActorSnapshot & { created: boolean }>;
  findByOpenidHmac?: (input: OpenidHmacLookup) => Promise<ActorSnapshot | null>;
};

export type MiniappRouterDeps = {
  now: () => number;
  hmacSecret?: string;
  hmacKeyVersion?: string;
  previousHmacSecret?: string;
  previousHmacKeyVersion?: string;
  identity: WxIdentity;
  profiles?: ProfileLookup;
  profileDirectory?: ProfileDirectory;
  listings?: ListingStore;
  storage?: StorageAdapter;
  catalog?: SchoolPlaceStore;
  embeddings?: EmbeddingStore;
  embedder?: Embedder;
  wanted?: WantedStore;
  recommendations?: RecommendationStore;
  notifications?: NotificationStore;
  subscriptions?: SubscriptionService;
  campusIds?: {
    h5PublicUrl: string;
    stateSecret: string;
    store: CampusIdsStore;
  };
  im?: ImDealStore;
  imCredentials?: ImCredentials;
  offers?: OfferStore;
  deals?: DealLifecycleStore;
  reports?: ReportStore;
  nextReportId?: () => string;
  listingAppeals?: ListingAppealStore;
  nextAppealId?: () => string;
  aiJobs?: AiJobRepository;
  nextAiJobId?: () => string;
  aiExtractEnabled?: boolean;
  idempotency?: MemoryIdempotencyStore;
  contextRequestId?: string;
  enforceCampus?: boolean;
  limits?: {
    maxListingMedia?: number;
    maxWantedMedia?: number;
    maxUploadBytes?: number;
  };
};

const HMAC_KEY_VERSION_PATTERN = /^[a-zA-Z0-9_.-]{1,32}$/;
const HMAC_KEY_FINGERPRINT_INPUT = "dormdeal:openid-hmac-key-fingerprint";
const MIN_HMAC_SECRET_LENGTH = 32;

function resolveRequestId(raw: unknown, fallback?: string): MiniappRequest {
  try {
    return parseMiniappRequest(raw);
  } catch {
    return {
      action: "invalid",
      requestId: fallback || "missing",
      input: {},
    };
  }
}

const MINIAPP_POLICY_ACTIONS = {
  "health.ping": "session.bootstrap",
  "catalog.get": "session.bootstrap",
  "session.bootstrap": "session.bootstrap",
  "profile.get": "session.bootstrap",
  "profile.overview.get": "session.bootstrap",
  "profile.update": "session.bootstrap",
  "me.snapshot": "session.bootstrap",
  "campus.ids.start": "session.bootstrap",
  "campus.verification.create": "session.bootstrap",
  "campus.verification.get": "session.bootstrap",
  "listing.draft.create": "listing.draft.create",
  "listing.draft.get": "listing.draft.create",
  "listing.draft.update": "listing.draft.create",
  "media.uploadSession.create": "listing.draft.create",
  "media.upload.complete": "listing.draft.create",
  "listing.aiExtract.request": "listing.aiExtract",
  "listing.aiExtract.adopt": "listing.aiExtract",
  "aiJob.get": "listing.aiExtract",
  "listing.publish": "listing.publish",
  "listing.get": "session.bootstrap",
  "listing.search": "session.bootstrap",
  "listing.mine": "session.bootstrap",
  "listing.remove": "session.bootstrap",
  "feed.recommend": "session.bootstrap",
  "interaction.view": "session.bootstrap",
  "recommendation.hide": "session.bootstrap",
  "recommendation.preference.get": "session.bootstrap",
  "recommendation.preference.set": "session.bootstrap",
  "wanted.parse.request": "wanted.create",
  "wanted.create": "wanted.create",
  "wanted.media.attach": "wanted.create",
  "wanted.update": "wanted.create",
  "wanted.mine": "wanted.create",
  "wanted.get": "session.bootstrap",
  "wanted.search": "session.bootstrap",
  "wanted.close": "wanted.create",
  "match.forWanted": "session.bootstrap",
  "match.forListing": "session.bootstrap",
  "match.hide": "session.bootstrap",
  "match.contact": "offer.create",
  "favorite.set": "session.bootstrap",
  "favorite.list": "session.bootstrap",
  "history.list": "session.bootstrap",
  "history.clear": "session.bootstrap",
  "im.userSig.issue": "deal.transition",
  "im.context.open": "deal.transition",
  "im.thread.list": "deal.transition",
  "im.message.list": "deal.transition",
  "im.message.send": "deal.transition",
  "offer.create": "offer.create",
  "offer.counter": "offer.create",
  "offer.respond": "offer.create",
  "offer.withdraw": "offer.create",
  "offer.list": "offer.create",
  "deal.detail": "deal.transition",
  "deal.command": "deal.transition",
  "deal.get": "deal.transition",
  "deal.transition": "deal.transition",
  "subscription.get": "session.bootstrap",
  "subscription.update": "session.bootstrap",
  "notification.list": "session.bootstrap",
  "notification.read": "session.bootstrap",
  "report.create": "report.create",
  "listing.appeal.create": "listing.appeal",
} satisfies Record<MiniappAction, PolicyAction>;

function policyActionFor(action: MiniappAction): PolicyAction {
  return MINIAPP_POLICY_ACTIONS[action];
}

function openidHmacLookup(deps: MiniappRouterDeps): OpenidHmacLookup | null {
  const { openid, appid } = deps.identity;
  if (!openid || !appid || !deps.hmacSecret || deps.hmacSecret.length < MIN_HMAC_SECRET_LENGTH) {
    return null;
  }

  const hmacKeyVersion = deps.hmacKeyVersion?.trim() || "v1";
  if (!HMAC_KEY_VERSION_PATTERN.test(hmacKeyVersion)) return null;

  const previousSecret = deps.previousHmacSecret;
  const previousVersion = deps.previousHmacKeyVersion?.trim();
  if (Boolean(previousSecret) !== Boolean(previousVersion)) return null;
  if (previousVersion && !HMAC_KEY_VERSION_PATTERN.test(previousVersion)) return null;
  if (previousVersion === hmacKeyVersion) return null;
  if (previousSecret && previousSecret.length < MIN_HMAC_SECRET_LENGTH) return null;

  const openidHmac = hmacSha256Hex(deps.hmacSecret, openid);
  const hmacKeyFingerprint = hmacSha256Hex(deps.hmacSecret, HMAC_KEY_FINGERPRINT_INPUT);
  if (!previousSecret || !previousVersion) {
    return { appid, openidHmac, hmacKeyVersion, hmacKeyFingerprint };
  }

  return {
    appid,
    openidHmac,
    hmacKeyVersion,
    hmacKeyFingerprint,
    previousOpenidHmac: hmacSha256Hex(previousSecret, openid),
    previousHmacKeyVersion: previousVersion,
    previousHmacKeyFingerprint: hmacSha256Hex(previousSecret, HMAC_KEY_FINGERPRINT_INPUT),
  };
}

function toSessionView(
  profile: ActorSnapshot,
  enforceCampus: boolean,
  aiExtractEnabled: boolean,
): SessionView {
  return {
    profileId: profile.profileId,
    created: profile.created,
    role: profile.role,
    accountStatus: profile.accountStatus,
    campusStatus: profile.campusStatus,
    schoolId: profile.schoolId ?? PILOT_SCHOOL_ID,
    schoolName: profile.schoolName ?? PILOT_SCHOOL_NAME,
    nickname: profile.nickname ?? null,
    avatarPath: profile.avatarPath ?? null,
    featureFlags: {
      campusEnforced: enforceCampus,
      aiExtract: aiExtractEnabled,
    },
  };
}

export async function handleMiniappRequest(
  raw: unknown,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  let request: MiniappRequest;
  try {
    request = parseMiniappRequest(raw);
  } catch {
    const recovered = resolveRequestId(raw, deps.contextRequestId);
    return fail(recovered.requestId, "INVALID_INPUT");
  }

  const requestId = request.requestId || deps.contextRequestId || "missing";
  const enforceCampus = deps.enforceCampus !== false;

  if (!MINIAPP_ACTION_SET.has(request.action)) {
    return fail(requestId, "INVALID_INPUT", { action: request.action });
  }

  if (request.action === "health.ping") {
    return ok(requestId, { service: "miniapp-api", pong: true });
  }

  if (request.action === "catalog.get") {
    return handleCatalogGet(request, requestId, deps);
  }

  if (!PUBLIC_MINIAPP_ACTIONS.has(request.action as never) && !deps.identity.openid) {
    return fail(requestId, "UNAUTHENTICATED", { reason: "no_openid" }, "no_openid");
  }

  if (request.action === "session.bootstrap") {
    return bootstrapSession(requestId, deps, enforceCampus);
  }

  const resolved = await resolveActor(deps);
  if (resolved.kind === "internal") return fail(requestId, "INTERNAL");
  if (resolved.kind === "unauthenticated") {
    return fail(requestId, "UNAUTHENTICATED", { reason: "no_profile" });
  }
  const actor = resolved.actor;
  const decision = evaluatePolicy({
    accountStatus: actor.accountStatus,
    campusStatus: actor.campusStatus,
    role: actor.role,
    action: policyActionFor(request.action as MiniappAction),
    enforceCampus,
  });
  if (!decision.allow) {
    return fail(requestId, decision.code);
  }

  if (!IMPLEMENTED_MINIAPP_ACTIONS.has(request.action as never)) {
    return fail(requestId, "NOT_IMPLEMENTED", { action: request.action });
  }

  return dispatchImplemented(request, requestId, actor, deps);
}

async function dispatchImplemented(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  if (request.action === "deal.detail" || request.action === "deal.command")
    return handleDealLifecycle(request, requestId, actor, deps);
  if (request.action === "profile.get") {
    return handleProfileGet(request, requestId, actor, deps);
  }
  if (request.action === "profile.overview.get") {
    return handleProfileOverviewGet(request, requestId, actor, deps);
  }
  if (request.action === "profile.update") {
    return handleProfileUpdate(request, requestId, actor, deps);
  }
  if (request.action === "subscription.get") {
    if (!deps.subscriptions) return ok(requestId, { configured: false, items: [] });
    return ok(requestId, await deps.subscriptions.view(actor.profileId));
  }
  if (request.action === "subscription.update") {
    const parsed = SubscriptionUpdateInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.subscriptions) return fail(requestId, "INVALID_STATE");
    const result = await deps.subscriptions.update(
      actor.profileId,
      deps.identity.openid ?? "",
      parsed.data,
    );
    return result.ok
      ? ok(requestId, await deps.subscriptions.view(actor.profileId))
      : domainFail(requestId, result);
  }
  if (request.action === "notification.list") {
    const parsed = NotificationListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.notifications) return fail(requestId, "INTERNAL");
    return ok(requestId, await listNotifications(deps.notifications, actor.profileId, parsed.data));
  }
  if (request.action === "notification.read") {
    const parsed = NotificationReadInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.notifications) return fail(requestId, "INTERNAL");
    return ok(requestId, await readNotifications(deps.notifications, actor.profileId, parsed.data));
  }
  if (isRecommendationAction(request.action)) {
    return handleRecommendationAction(request, requestId, actor, deps);
  }
  if (request.action === "campus.ids.start") {
    return handleCampusIdsStart(request, requestId, actor, deps);
  }
  if (request.action === "campus.verification.get") {
    const parsed = CampusVerificationGetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const bound = actor.campusStatus === "verified";
    return ok(requestId, {
      campusStatus: actor.campusStatus,
      bound,
      canUnbind: bound,
    });
  }
  if (request.action === "campus.verification.create") {
    return fail(
      requestId,
      "INVALID_INPUT",
      { reason: "use_campus_ids_start" },
      "请使用西电 IDS 认证",
    );
  }
  if (request.action === "im.userSig.issue") {
    return ok(requestId, issueUserSig(actor.profileId, deps.imCredentials));
  }
  if (
    request.action === "im.context.open" ||
    request.action === "im.thread.list" ||
    request.action === "im.message.list" ||
    request.action === "im.message.send" ||
    request.action === "deal.get" ||
    request.action === "deal.transition"
  ) {
    if (!deps.listings || !deps.im) return fail(requestId, "INTERNAL");
    return handleImDeal(request, requestId, actor, deps);
  }
  if (
    request.action === "offer.create" ||
    request.action === "offer.counter" ||
    request.action === "offer.respond" ||
    request.action === "offer.withdraw" ||
    request.action === "offer.list"
  ) {
    return handleOffer(request, requestId, actor, deps);
  }
  if (request.action === "report.create") {
    if (!deps.reports) return fail(requestId, "INTERNAL", { reason: "report_store_missing" });
    const result = await createReport({
      reporterId: actor.profileId,
      body: request.input ?? {},
      store: deps.reports,
      nextId: deps.nextReportId,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }
  if (request.action === "listing.appeal.create") {
    if (!deps.listings || !deps.listingAppeals) {
      return fail(requestId, "INTERNAL", { reason: "listing_appeal_store_missing" });
    }
    const result = await createListingAppeal({
      actorId: actor.profileId,
      request: request.input ?? {},
      listings: deps.listings,
      appeals: deps.listingAppeals,
      now: deps.now(),
      requestId,
      nextId: deps.nextAppealId,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }
  if (request.action === "listing.aiExtract.request") {
    return requestAiExtraction(requestId, request.input, actor, deps);
  }
  if (request.action === "aiJob.get") {
    return getAiJob(requestId, request.input, actor, deps);
  }
  if (request.action === "listing.aiExtract.adopt") {
    return adoptAiExtraction(requestId, request.input, actor, deps);
  }
  if (!deps.listings || !deps.storage) return fail(requestId, "INTERNAL");
  const listings = deps.listings;
  const storage = deps.storage;

  if (request.action === "listing.draft.create") {
    const parsed = ListingDraftCreateInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await createListingDraft(listings, {
      sellerId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "listing.draft.get") {
    const parsed = ListingDraftGetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await getListingDraft(listings, parsed.data.listingId, actor.profileId);
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "listing.draft.update") {
    const parsed = ListingDraftUpdateInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await updateListingDraft(listings, {
      sellerId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "media.uploadSession.create") {
    const parsed = MediaUploadSessionCreateInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await createUploadSession(listings, {
      sellerId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
      maxMedia: deps.limits?.maxListingMedia,
      maxBytes: deps.limits?.maxUploadBytes,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "media.upload.complete") {
    const parsed = MediaUploadCompleteInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await completeUpload(listings, storage, {
      sellerId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "listing.publish") {
    const parsed = ListingPublishInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await publishListing(listings, {
      sellerId: actor.profileId,
      now: deps.now(),
      requestId,
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "listing.get") {
    const parsed = ListingGetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await getPublicListing(listings, parsed.data.listingId, actor.profileId);
    if (!result.ok) return domainFail(requestId, result);
    const isFavorited = deps.recommendations
      ? await deps.recommendations.isFavorite(actor.profileId, parsed.data.listingId)
      : false;
    return ok(requestId, { ...result.data, isFavorited });
  }
  if (request.action === "me.snapshot") {
    const parsed = MeSnapshotInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const listingCounts = await listings.countBySeller(actor.profileId);
    const wantedCounts = deps.wanted
      ? await deps.wanted.countByBuyer(actor.profileId)
      : { open: 0, closed: 0 };
    const [favorites, history] = deps.recommendations
      ? await Promise.all([
          deps.recommendations.countFavorites(actor.profileId),
          deps.recommendations.countHistory(actor.profileId),
        ])
      : [0, 0];
    return ok(requestId, { listings: listingCounts, wanted: wantedCounts, favorites, history });
  }
  if (request.action === "listing.search") {
    const parsed = ListingSearchInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const data = await searchListings(listings, {
      ...parsed.data,
      embeddings: deps.embeddings,
      embedder: deps.embedder ?? createCampusHashEmbedder(),
    });
    return ok(requestId, data);
  }
  if (request.action === "listing.mine") {
    const parsed = ListingMineInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const data = await listMineListings(
      listings,
      actor.profileId,
      parsed.data.bucket ?? "selling",
      parsed.data.limit ?? 30,
      parsed.data.includeItems !== false,
    );
    return ok(requestId, data);
  }
  if (request.action === "listing.remove") {
    const parsed = ListingRemoveInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await removeListing(listings, {
      sellerId: actor.profileId,
      now: deps.now(),
      requestId,
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "wanted.media.attach") {
    if (!deps.wanted || !storage) return fail(requestId, "INTERNAL");
    const parsed = WantedMediaAttachInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await attachWantedMedia(deps.wanted, storage, {
      buyerId: actor.profileId,
      ...parsed.data,
      maxMedia: deps.limits?.maxWantedMedia,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (
    request.action === "wanted.create" ||
    request.action === "wanted.get" ||
    request.action === "wanted.search" ||
    request.action === "wanted.mine"
  ) {
    if (!deps.wanted) return fail(requestId, "INTERNAL");
    if (request.action === "wanted.create") {
      const parsed = WantedCreateInputSchema.safeParse(request.input ?? {});
      if (!parsed.success) return fail(requestId, "INVALID_INPUT");
      const result = await createWanted(deps.wanted, {
        buyerId: actor.profileId,
        now: deps.now(),
        ...parsed.data,
      });
      return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
    }
    if (request.action === "wanted.get") {
      const parsed = WantedGetInputSchema.safeParse(request.input ?? {});
      if (!parsed.success) return fail(requestId, "INVALID_INPUT");
      const result = await getWanted(deps.wanted, parsed.data.wantedId, actor.profileId);
      return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
    }
    if (request.action === "wanted.mine") {
      const parsed = WantedMineInputSchema.safeParse(request.input ?? {});
      if (!parsed.success) return fail(requestId, "INVALID_INPUT");
      const data = await listMineWanted(
        deps.wanted,
        actor.profileId,
        parsed.data.bucket ?? "open",
        parsed.data.limit ?? 30,
        parsed.data.includeItems !== false,
      );
      return ok(requestId, data);
    }
    const parsed = WantedSearchInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const data = await searchWanted(deps.wanted, {
      ...parsed.data,
      embeddings: deps.embeddings,
      embedder: deps.embedder ?? createCampusHashEmbedder(),
    });
    return ok(requestId, data);
  }
  return fail(requestId, "NOT_IMPLEMENTED", { action: request.action });
}

async function requestAiExtraction(
  requestId: string,
  input: unknown,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = ListingAiExtractRequestSchema.safeParse(input);
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (deps.aiExtractEnabled !== true) {
    return fail(requestId, "INVALID_STATE", { reason: "ai_extract_disabled" });
  }
  if (!deps.aiJobs || !deps.nextAiJobId)
    return fail(requestId, "INTERNAL", { reason: "ai_job_store_missing" });
  if (!deps.listings) return fail(requestId, "INTERNAL", { reason: "listing_store_missing" });
  const listing = await deps.listings.get(parsed.data.listingId);
  if (!listing || listing.sellerId !== actor.profileId)
    return fail(requestId, "RESOURCE_NOT_FOUND");
  const requestedMedia = new Set(parsed.data.mediaIds);
  // Draft extraction runs before publish-time listing moderation; accept any
  // uploaded image that has not been rejected. Rejected media stay blocked.
  const usableMedia = listing.media.filter(
    (item) => requestedMedia.has(item.mediaId) && item.moderationStatus !== "rejected",
  );
  const mediaReady =
    requestedMedia.size === parsed.data.mediaIds.length &&
    usableMedia.length === requestedMedia.size;
  if (!mediaReady) return fail(requestId, "INVALID_STATE", { reason: "ai_media_unavailable" });
  const queued = await requestListingExtraction({
    request: { ...parsed.data, profileId: actor.profileId },
    jobs: deps.aiJobs,
    now: deps.now,
    nextId: deps.nextAiJobId,
  }).catch((error: unknown) => {
    const code =
      error && typeof error === "object" && "code" in error && typeof error.code === "string"
        ? error.code
        : "INTERNAL";
    if (code === "RESOURCE_NOT_FOUND") return fail(requestId, "RESOURCE_NOT_FOUND");
    if (code === "INVALID_STATE") return fail(requestId, "INVALID_STATE");
    return fail(requestId, "INTERNAL");
  });
  if ("ok" in queued) return queued;
  return ok(requestId, queued);
}

async function getAiJob(
  requestId: string,
  input: unknown,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const jobId =
    typeof input === "object" &&
    input !== null &&
    "jobId" in input &&
    typeof input.jobId === "string"
      ? input.jobId
      : "";
  if (!jobId || jobId.length > 32) return fail(requestId, "INVALID_INPUT");
  if (!deps.aiJobs) return fail(requestId, "INTERNAL", { reason: "ai_job_store_missing" });
  const job = await deps.aiJobs.getForProfile(jobId, actor.profileId);
  return job ? ok(requestId, toAiJobView(job)) : fail(requestId, "RESOURCE_NOT_FOUND");
}

async function adoptAiExtraction(
  requestId: string,
  input: unknown,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = ListingAiExtractAdoptSchema.safeParse(input);
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (!deps.aiJobs) return fail(requestId, "INTERNAL", { reason: "ai_job_store_missing" });
  try {
    await deps.aiJobs.recordAdoption(
      parsed.data.jobId,
      actor.profileId,
      parsed.data.fieldKeys,
      deps.now(),
    );
    return ok(requestId, { adopted: parsed.data.fieldKeys });
  } catch {
    return fail(requestId, "INVALID_STATE");
  }
}

async function handleCatalogGet(
  request: MiniappRequest,
  requestId: string,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = CatalogGetInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  const schoolId = parsed.data.schoolId || PILOT_SCHOOL_ID;
  if (!deps.catalog) {
    if (schoolId !== PILOT_SCHOOL_ID) return fail(requestId, "RESOURCE_NOT_FOUND");
    return ok(requestId, cloneSchoolCatalog(PILOT_SCHOOL_CATALOG));
  }
  const catalog = await deps.catalog.getCatalog(schoolId);
  if (!catalog) return fail(requestId, "RESOURCE_NOT_FOUND");
  return ok(requestId, catalog);
}

async function handleProfileGet(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = ProfileGetInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  const targetId = parsed.data.profileId ?? actor.profileId;
  const isSelf = targetId === actor.profileId;
  if (isSelf) {
    return ok(
      requestId,
      publicProfileView(
        {
          profileId: actor.profileId,
          nickname: actor.nickname ?? null,
          avatarPath: actor.avatarPath ?? null,
          accountStatus: actor.accountStatus,
          campusStatus: actor.campusStatus,
          role: actor.role,
          schoolId: actor.schoolId ?? PILOT_SCHOOL_ID,
          schoolName: actor.schoolName ?? PILOT_SCHOOL_NAME,
        },
        true,
      ),
    );
  }
  if (!deps.profileDirectory) return fail(requestId, "INTERNAL");
  const record = await deps.profileDirectory.get(targetId);
  if (!record || record.accountStatus !== "active") return fail(requestId, "RESOURCE_NOT_FOUND");
  return ok(requestId, publicProfileView(record, false));
}

async function handleProfileOverviewGet(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = ProfileOverviewGetInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (!deps.profileDirectory || !deps.listings || !deps.wanted) {
    return fail(requestId, "INTERNAL");
  }
  const targetId = parsed.data.profileId;
  const record = await deps.profileDirectory.get(targetId);
  if (!record || record.accountStatus !== "active") return fail(requestId, "RESOURCE_NOT_FOUND");
  const limit = parsed.data.limit ?? 20;
  const listingsOffset = parsed.data.listingsOffset ?? 0;
  const wantedOffset = parsed.data.wantedOffset ?? 0;
  const [listingRows, wantedRows] = await Promise.all([
    deps.listings.listBySeller(targetId, listingsOffset + limit + 1, ["active"]),
    deps.wanted.listByBuyer(targetId, wantedOffset + limit + 1, ["active"]),
  ]);
  const listings = listingRows.slice(listingsOffset, listingsOffset + limit);
  const wanted = wantedRows.slice(wantedOffset, wantedOffset + limit);
  return ok(requestId, {
    profile: publicProfileView(record, targetId === actor.profileId),
    listings: listings.map((item) => listingToCard(item, null)),
    wanted: wanted.map((item) => wantedToCard(item, null)),
    listingsNextOffset:
      listingRows.length > listingsOffset + limit &&
      ProfileOverviewGetInputSchema.shape.listingsOffset.safeParse(listingsOffset + limit).success
        ? listingsOffset + limit
        : null,
    wantedNextOffset:
      wantedRows.length > wantedOffset + limit &&
      ProfileOverviewGetInputSchema.shape.wantedOffset.safeParse(wantedOffset + limit).success
        ? wantedOffset + limit
        : null,
  });
}

async function handleProfileUpdate(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = ProfileUpdateInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (!deps.profileDirectory) return fail(requestId, "INTERNAL");

  let record = await deps.profileDirectory.get(actor.profileId);
  if (!record || record.accountStatus !== "active") return fail(requestId, "RESOURCE_NOT_FOUND");

  // Validate every requested change before the first write. A rejected nickname
  // must not leave a successful avatar update behind on a combined request.
  const nickname =
    parsed.data.nickname === undefined ? undefined : normalizeNickname(parsed.data.nickname);
  if (nickname === null) return fail(requestId, "INVALID_INPUT", { field: "nickname" });

  if (parsed.data.setAvatar) {
    record = await deps.profileDirectory.updateAvatar(actor.profileId, newId("avt_"));
  }

  if (nickname !== undefined) {
    record = await deps.profileDirectory.updateNickname(actor.profileId, nickname);
  }

  return ok(requestId, publicProfileView({ ...record, campusStatus: actor.campusStatus }, true));
}

async function handleCampusIdsStart(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const parsed = CampusIdsStartInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (!deps.campusIds) return fail(requestId, "INTERNAL");
  const result = await startCampusIds({
    intent: parsed.data.intent,
    profileId: actor.profileId,
    campusStatus: actor.campusStatus,
    h5PublicUrl: deps.campusIds.h5PublicUrl,
    stateSecret: deps.campusIds.stateSecret,
    now: deps.now(),
    store: deps.campusIds.store,
  });
  if (!result.ok) return fail(requestId, result.code, result.details);
  return ok(requestId, { url: result.url, expiresAt: result.expiresAt });
}

async function resolveActor(
  deps: MiniappRouterDeps,
): Promise<
  { kind: "ok"; actor: ActorSnapshot } | { kind: "internal" } | { kind: "unauthenticated" }
> {
  const lookup = openidHmacLookup(deps);
  if (!lookup || !deps.profiles?.findByOpenidHmac) return { kind: "internal" };
  const found = await deps.profiles.findByOpenidHmac(lookup);
  if (!found) return { kind: "unauthenticated" };
  return { kind: "ok", actor: found };
}

async function bootstrapSession(
  requestId: string,
  deps: MiniappRouterDeps,
  enforceCampus: boolean,
): Promise<MiniappResponse> {
  if (!deps.identity.openid) {
    return fail(requestId, "UNAUTHENTICATED", { reason: "no_openid" }, "no_openid");
  }
  if (!deps.profiles) {
    return fail(requestId, "INTERNAL");
  }

  const lookup = openidHmacLookup(deps);
  if (!lookup) return fail(requestId, "INTERNAL");

  const actorKey = lookup.openidHmac;
  const bodyHash = sha256Hex("session.bootstrap");
  const store = deps.idempotency ?? new MemoryIdempotencyStore();
  const existing = store.lookup("session.bootstrap", actorKey, actorKey, bodyHash, deps.now());
  if (existing.kind === "conflict") {
    return fail(requestId, "CONFLICT", { reason: "idempotency_payload_mismatch" });
  }
  if (existing.kind === "replay") {
    return JSON.parse(existing.record.responseJson) as MiniappResponse;
  }

  const profile = await deps.profiles.findOrCreateByOpenidHmac(lookup);
  const decision = evaluatePolicy({
    accountStatus: profile.accountStatus,
    campusStatus: profile.campusStatus,
    role: profile.role,
    action: "session.bootstrap",
    enforceCampus,
  });
  if (!decision.allow) {
    return fail(requestId, decision.code);
  }
  await deps.profileDirectory?.touchLastActive?.(profile.profileId, deps.now());
  const response = ok(
    requestId,
    toSessionView(profile, enforceCampus, deps.aiExtractEnabled === true),
  );
  store.put({
    scope: "session.bootstrap",
    actorId: actorKey,
    key: actorKey,
    requestHash: bodyHash,
    responseJson: JSON.stringify(response),
    expiresAt: deps.now() + 24 * 60 * 60 * 1000,
  });
  return response;
}

export async function withIdempotency<T extends MiniappResponse>(
  store: MemoryIdempotencyStore,
  input: {
    scope: string;
    actorId: string;
    key: string;
    requestHash: string;
    now: number;
    ttlMs?: number;
    run: () => Promise<T>;
  },
): Promise<T | MiniappResponse> {
  const found = store.lookup(input.scope, input.actorId, input.key, input.requestHash, input.now);
  if (found.kind === "conflict") {
    return fail("unknown", "CONFLICT", { reason: "idempotency_payload_mismatch" });
  }
  if (found.kind === "replay") {
    return JSON.parse(found.record.responseJson) as T;
  }
  const result = await input.run();
  store.put({
    scope: input.scope,
    actorId: input.actorId,
    key: input.key,
    requestHash: input.requestHash,
    responseJson: JSON.stringify(result),
    expiresAt: input.now + (input.ttlMs ?? 24 * 60 * 60 * 1000),
  });
  return result;
}
