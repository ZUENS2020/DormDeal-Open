import {
  OPEN_DEAL_STATUSES,
  PILOT_IDS_PROVIDER_ID,
  planUnbindTakedown,
  type CampusIdsStore,
  type CampusIdentityRecord,
  type CampusIdentityType,
  type UnbindEffects,
} from "@dormdeal/domain";
import type { CampusIdsIntent } from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import { execSql } from "./mysql.js";
import { asText, sqlAffected, sqlField, sqlRows } from "./sql-result.js";

const UNUSED = "1000-01-01 00:00:00";
const OPEN_DEAL_SQL = OPEN_DEAL_STATUSES.map((status) => `'${status}'`).join(", ");

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

function sqlDate(ms: number): string {
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 23)}`;
}

function asIdentityType(value: unknown): CampusIdentityType {
  const text = asText(value);
  if (text === "student" || text === "staff" || text === "unknown") return text;
  return "unknown";
}

function recordFromRow(row: Record<string, unknown>): CampusIdentityRecord {
  return {
    id: asText(sqlField(row, "id")),
    profileId: asText(sqlField(row, "profile_id")),
    providerId: asText(sqlField(row, "provider_id")),
    schoolId: asText(sqlField(row, "school_id")) || "sch_xidian",
    status: asText(sqlField(row, "status")) === "revoked" ? "revoked" : "approved",
    identityType: asIdentityType(sqlField(row, "identity_type")),
    externalIdHmac: asText(sqlField(row, "external_id_hmac")),
    legalNameCiphertext: asText(sqlField(row, "legal_name_ciphertext")),
    boundAt: Date.parse(asText(sqlField(row, "bound_at"))) || 0,
    unboundAt: asText(sqlField(row, "unbound_at"))
      ? Date.parse(asText(sqlField(row, "unbound_at")))
      : null,
    expiresAt: Date.parse(asText(sqlField(row, "expires_at"))) || 0,
  };
}

async function approvedBy(
  runSql: SqlExecutor,
  sql: string,
  params: unknown[],
): Promise<CampusIdentityRecord | null> {
  const rows = sqlRows(await runSql(sql, params));
  if (rows.length === 0) return null;
  return recordFromRow(rows[0] ?? {});
}

export function createMysqlCampusIdsStore(runSql: SqlExecutor = execSql): CampusIdsStore {
  return {
    async putState(nonce, profileId, intent: CampusIdsIntent, expiresAt) {
      await runSql(
        "INSERT INTO campus_ids_states (nonce, profile_id, intent, expires_at, consumed_at, _openid) VALUES (?, ?, ?, ?, ?, '')",
        [nonce, profileId, intent, sqlDate(expiresAt), UNUSED],
      );
    },
    async consumeState(nonce, now) {
      const rows = sqlRows(
        await runSql(
          "SELECT profile_id, intent, expires_at, consumed_at FROM campus_ids_states WHERE nonce = ? LIMIT 1",
          [nonce],
        ),
      );
      const row = rows[0];
      if (!row) return null;
      const consumedAt = asText(sqlField(row, "consumed_at")) || UNUSED;
      if (consumedAt !== UNUSED) return null;
      const expiresAt = Date.parse(asText(sqlField(row, "expires_at")).replace(" ", "T") + "Z");
      if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
      const updated = await runSql(
        "UPDATE campus_ids_states SET consumed_at = ? WHERE nonce = ? AND consumed_at = ?",
        [sqlDate(now), nonce, UNUSED],
      );
      if (sqlAffected(updated) === 0) return null;
      const intent = asText(sqlField(row, "intent"));
      if (intent !== "bind" && intent !== "unbind") return null;
      return { profileId: asText(sqlField(row, "profile_id")), intent };
    },
    async consumeTicket(ticketHmac, now) {
      try {
        await runSql(
          "INSERT INTO campus_ids_tickets (ticket_hmac, consumed_at, _openid) VALUES (?, ?, '')",
          [ticketHmac, sqlDate(now)],
        );
        return true;
      } catch {
        return false;
      }
    },
    async findApprovedByProfile(profileId) {
      return approvedBy(
        runSql,
        "SELECT cv.id, cv.profile_id, cv.provider_id, p.school_id, cv.status, cv.identity_type, cv.external_id_hmac, cv.legal_name_ciphertext, cv.bound_at, cv.unbound_at, cv.expires_at FROM campus_verifications cv LEFT JOIN campus_identity_providers p ON p.id = cv.provider_id WHERE cv.profile_id = ? AND cv.status = 'approved' LIMIT 1",
        [profileId],
      );
    },
    async findApprovedByHmac(providerId, hmac) {
      return approvedBy(
        runSql,
        "SELECT cv.id, cv.profile_id, cv.provider_id, p.school_id, cv.status, cv.identity_type, cv.external_id_hmac, cv.legal_name_ciphertext, cv.bound_at, cv.unbound_at, cv.expires_at FROM campus_verifications cv LEFT JOIN campus_identity_providers p ON p.id = cv.provider_id WHERE cv.provider_id = ? AND cv.external_id_hmac = ? AND cv.status = 'approved' LIMIT 1",
        [providerId, hmac],
      );
    },
    async insertApproved(record) {
      await runSql(
        "INSERT INTO campus_verifications (id, profile_id, provider_id, status, identity_type, external_id_hmac, legal_name_ciphertext, bound_at, unbound_at, campus_uid_hmac_key_version, expires_at, _openid) VALUES (?, ?, ?, 'approved', ?, ?, ?, ?, ?, 'v1', ?, '')",
        [
          record.id,
          record.profileId,
          record.providerId || PILOT_IDS_PROVIDER_ID,
          record.identityType,
          record.externalIdHmac,
          record.legalNameCiphertext,
          sqlDate(record.boundAt),
          UNUSED,
          sqlDate(record.expiresAt),
        ],
      );
    },
    async revokeApproved(profileId, now) {
      const current = await this.findApprovedByProfile(profileId);
      if (!current) return null;
      await runSql(
        "UPDATE campus_verifications SET status = 'revoked', unbound_at = ? WHERE id = ? AND status = 'approved'",
        [sqlDate(now), current.id],
      );
      return { ...current, status: "revoked", unboundAt: now };
    },
    async applyUnbindEffects(profileId): Promise<UnbindEffects> {
      const listingRows = sqlRows(
        await runSql("SELECT id, status FROM listings WHERE seller_id = ?", [profileId]),
      );
      const wantedRows = sqlRows(
        await runSql("SELECT id, status FROM wanted_requests WHERE buyer_id = ?", [profileId]),
      );
      const offerRows = sqlRows(
        await runSql(
          "SELECT o.id, o.listing_id, o.status FROM offers o INNER JOIN listings l ON l.id = o.listing_id WHERE l.seller_id = ?",
          [profileId],
        ),
      );
      const openRows = sqlRows(
        await runSql(
          `SELECT listing_id FROM deals WHERE (buyer_id = ? OR seller_id = ?) AND status IN (${OPEN_DEAL_SQL})`,
          [profileId, profileId],
        ),
      );
      const plan = planUnbindTakedown({
        listings: listingRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          ownerId: profileId,
          status: asText(sqlField(row, "status")),
        })),
        wanted: wantedRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          ownerId: profileId,
          status: asText(sqlField(row, "status")),
        })),
        offers: offerRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          listingId: asText(sqlField(row, "listing_id")),
          status: asText(sqlField(row, "status")),
        })),
        openDealListingIds: openRows.map((row) => asText(sqlField(row, "listing_id"))),
      });
      if (plan.listingIds.length > 0) {
        await runSql(
          `UPDATE listings SET status = 'removed' WHERE seller_id = ? AND status = 'active' AND id IN (${plan.listingIds.map(() => "?").join(",")})`,
          [profileId, ...plan.listingIds],
        );
      }
      if (plan.wantedIds.length > 0) {
        await runSql(
          `UPDATE wanted_requests SET status = 'cancelled' WHERE buyer_id = ? AND status = 'active' AND id IN (${plan.wantedIds.map(() => "?").join(",")})`,
          [profileId, ...plan.wantedIds],
        );
      }
      if (plan.expiredOfferIds.length > 0) {
        await runSql(
          `UPDATE offers SET status = 'expired' WHERE status IN ('proposed', 'countered') AND id IN (${plan.expiredOfferIds.map(() => "?").join(",")})`,
          plan.expiredOfferIds,
        );
      }
      await runSql(
        "INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, 'campus_verification.unbound', 'profile', ?, JSON_OBJECT('reason', 'campus_unbound'), 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        [newId("evt_"), profileId],
      );
      return plan;
    },
  };
}

export async function loadApprovedNameCiphertext(
  profileId: string,
  runSql: SqlExecutor = execSql,
): Promise<{ ciphertext: string; schoolId: string } | null> {
  const rows = sqlRows(
    await runSql(
      "SELECT cv.legal_name_ciphertext, p.school_id FROM campus_verifications cv INNER JOIN campus_identity_providers p ON p.id = cv.provider_id WHERE cv.profile_id = ? AND cv.status = 'approved' LIMIT 1",
      [profileId],
    ),
  );
  const ciphertext = asText(sqlField(rows[0] ?? {}, "legal_name_ciphertext"));
  if (!ciphertext) return null;
  return { ciphertext, schoolId: asText(sqlField(rows[0] ?? {}, "school_id")) || "sch_xidian" };
}

export async function insertCampusNameAudit(input: {
  actorId: string;
  profileId: string;
  reason: string;
  requestId: string;
  runSql?: SqlExecutor;
}): Promise<void> {
  const runSql = input.runSql ?? execSql;
  await runSql(
    "INSERT INTO audit_logs (id, actor_type, actor_id, action, target_type, target_id, before_json, after_json, request_id, _openid) VALUES (?, 'admin', ?, 'campus.name.reveal', 'profile', ?, JSON_OBJECT('reason', ?), JSON_OBJECT(), ?, '')",
    [
      `${newId("aud_")}`,
      input.actorId,
      input.profileId,
      input.reason.slice(0, 200),
      input.requestId,
    ],
  );
}
