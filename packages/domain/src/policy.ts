export type AccountStatus = "active" | "blocked" | "deleted";
export type CampusStatus = "unverified" | "pending" | "verified" | "expired" | "rejected";
export type ActorRole = "user" | "reviewer" | "moderator" | "school_admin" | "platform_admin";

export type PolicyAction =
  | "session.bootstrap"
  | "listing.publish"
  | "listing.draft.create"
  | "listing.aiExtract"
  | "wanted.create"
  | "offer.create"
  | "deal.transition"
  | "report.create"
  | "listing.appeal"
  | "admin.moderate";

export type PolicyInput = {
  accountStatus: AccountStatus;
  campusStatus: CampusStatus;
  role: ActorRole;
  action: PolicyAction;
  sameSchool?: boolean;
  resourceOwner?: boolean;
  enforceCampus?: boolean;
};

export type PolicyDecision =
  | { allow: true }
  | { allow: false; code: "UNAUTHENTICATED" | "ACCOUNT_BLOCKED" | "CAMPUS_REQUIRED" | "FORBIDDEN" };

const CAMPUS_REQUIRED_ACTIONS = new Set<PolicyAction>([
  "listing.publish",
  "listing.draft.create",
  "listing.aiExtract",
  "wanted.create",
  "offer.create",
]);

const ADMIN_ROLES = new Set<ActorRole>(["reviewer", "moderator", "school_admin", "platform_admin"]);

export function evaluatePolicy(input: PolicyInput): PolicyDecision {
  if (input.accountStatus === "deleted") {
    return { allow: false, code: "UNAUTHENTICATED" };
  }
  if (input.accountStatus === "blocked") {
    return { allow: false, code: "ACCOUNT_BLOCKED" };
  }
  if (input.action === "admin.moderate" && !ADMIN_ROLES.has(input.role)) {
    return { allow: false, code: "FORBIDDEN" };
  }
  if (
    input.enforceCampus !== false &&
    CAMPUS_REQUIRED_ACTIONS.has(input.action) &&
    input.campusStatus !== "verified"
  ) {
    return { allow: false, code: "CAMPUS_REQUIRED" };
  }
  if (input.sameSchool === false && input.role === "user") {
    return { allow: false, code: "FORBIDDEN" };
  }
  return { allow: true };
}

export function canPublish(input: Omit<PolicyInput, "action">): PolicyDecision {
  return evaluatePolicy({ ...input, action: "listing.publish" });
}
