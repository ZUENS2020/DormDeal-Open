export const ADMIN_ROLES = ["reviewer", "moderator", "school_admin", "platform_admin"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export type AdminAccountRecord = {
  authUid: string;
  profileId: string | null;
  role: AdminRole;
  schoolId: string | null;
  status: "active" | "disabled";
};

export type AccessTokenVerification =
  | { kind: "ok"; uid: string }
  | { kind: "invalid" }
  | { kind: "unavailable" };

export type AccessTokenVerifier = {
  verifyAccessToken: (accessToken: string) => Promise<AccessTokenVerification>;
};

export function isAdminRole(value: string): value is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(value);
}

export function mapAuthUidToAdmin(
  accounts: readonly AdminAccountRecord[],
  authUid: string,
): AdminAccountRecord | undefined {
  return accounts.find((row) => row.authUid === authUid && row.status === "active");
}

export function canAccessSchool(account: AdminAccountRecord, schoolId: string): boolean {
  if (account.role === "platform_admin") return true;
  if (!account.schoolId) return false;
  return account.schoolId === schoolId;
}

/** Header parse only. Never treat the raw Bearer value as an authenticated uid. */
export function extractBearerToken(authorization: string): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1];
}
