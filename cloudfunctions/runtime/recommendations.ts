import type { RecommendationStore } from "@dormdeal/domain";
import {
  RECOMMENDATION_ALGORITHM_VERSION,
  RECOMMENDATION_WEIGHTS_VERSION,
} from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import { execSql } from "./mysql.js";
import {
  asInt,
  asTime,
  datetime,
  favoriteFromRow,
  historyFromRow,
  interactionFromRow,
  packedVector,
  profileFromRow,
} from "./recommendation-mappers.js";
import { RECOMMENDATION_SQL } from "./recommendation-queries.js";
import { asText, sqlAffected, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

export function createMysqlRecommendationStore(runSql: SqlExecutor = execSql): RecommendationStore {
  return {
    async getPreference(profileId) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.getPreference, [profileId]));
      if (!rows[0]) return true;
      return asInt(sqlField(rows[0], "personalization_enabled"), 1) !== 0;
    },
    async setPreference(profileId, enabled) {
      await runSql(RECOMMENDATION_SQL.setPreference, [profileId, enabled ? 1 : 0]);
    },
    async isFavorite(profileId, listingId) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.isFavorite, [profileId, listingId]));
      return rows.length > 0;
    },
    async setFavorite(profileId, listingId, favorited) {
      // DOR-44: judge "changed" by the write's own affectedRows instead of a
      // pre-read SELECT. Two concurrent setFavorite(true) calls both used to
      // observe existed=false and both reported a change, double-counting the
      // `favorite` interaction. INSERT IGNORE / DELETE affectedRows is the
      // atomic source of truth: exactly one concurrent writer sees 1.
      const result = favorited
        ? await runSql(RECOMMENDATION_SQL.insertFavorite, [profileId, listingId])
        : await runSql(RECOMMENDATION_SQL.deleteFavorite, [profileId, listingId]);
      return sqlAffected(result) > 0;
    },
    async listFavorites(profileId, limit) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.listFavorites, [profileId, limit]));
      return rows.map(favoriteFromRow);
    },
    async countFavorites(profileId) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.countFavorites, [profileId]));
      return asInt(sqlField(rows[0] ?? {}, "cnt"));
    },
    async upsertHistory(profileId, listingId, now) {
      await runSql(RECOMMENDATION_SQL.upsertHistory, [profileId, listingId, datetime(now)]);
    },
    async listHistory(profileId, limit) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.listHistory, [profileId, limit]));
      return rows.map(historyFromRow);
    },
    async countHistory(profileId) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.countHistory, [profileId]));
      return asInt(sqlField(rows[0] ?? {}, "cnt"));
    },
    async clearHistoryAndImplicitInteractions(profileId) {
      await runSql(RECOMMENDATION_SQL.deleteImplicitInteractions, [profileId]);
      await runSql(RECOMMENDATION_SQL.deleteHistory, [profileId]);
    },
    async appendInteraction(interaction) {
      await runSql(RECOMMENDATION_SQL.insertInteraction, [
        interaction.id,
        interaction.profileId,
        interaction.targetType,
        interaction.targetId,
        interaction.action,
        interaction.metadata ? JSON.stringify(interaction.metadata) : null,
        datetime(interaction.createdAt),
      ]);
    },
    async listRecentInteractions(profileId, since, limit) {
      const rows = sqlRows(
        await runSql(RECOMMENDATION_SQL.listRecentInteractions, [
          profileId,
          datetime(since),
          limit,
        ]),
      );
      return rows.map((row) => interactionFromRow(row));
    },
    async hiddenTargetIds(profileId, targetType, since) {
      const rows = sqlRows(
        await runSql(RECOMMENDATION_SQL.hiddenTargetIds, [profileId, targetType, datetime(since)]),
      );
      return new Set(rows.map((row) => asText(sqlField(row, "target_id"))).filter(Boolean));
    },
    async getProfile(profileId, model) {
      const rows = sqlRows(await runSql(RECOMMENDATION_SQL.getProfile, [profileId, model]));
      return rows[0] ? profileFromRow(rows[0]) : null;
    },
    async upsertProfile(profile) {
      await runSql(RECOMMENDATION_SQL.upsertProfile, [
        profile.profileId,
        profile.model,
        profile.dimension,
        packedVector(profile.demandShortEmbedding),
        packedVector(profile.demandLongEmbedding),
        packedVector(profile.negativeEmbedding),
        packedVector(profile.supplyEmbedding),
        profile.demandPriceP25,
        profile.demandPriceMedian,
        profile.demandPriceP75,
        profile.supplyPriceP25,
        profile.supplyPriceMedian,
        profile.supplyPriceP75,
        profile.shortSourceCount,
        profile.longSourceCount,
        profile.negativeSourceCount,
        profile.supplySourceCount,
        profile.weightsVersion,
        profile.algorithmVersion,
        profile.lastInteractionAt ? datetime(profile.lastInteractionAt) : null,
        datetime(profile.computedAt),
      ]);
    },
    async listProfilesNeedingRebuild(model, limit) {
      const scanLimit = Math.max(limit * 3, limit);
      const [interactionRows, listingRows, wantedRows] = await Promise.all([
        runSql(RECOMMENDATION_SQL.candidateInteractionProfiles, [scanLimit]),
        runSql(RECOMMENDATION_SQL.candidateListingProfiles, [scanLimit]),
        runSql(RECOMMENDATION_SQL.candidateWantedProfiles, [scanLimit]),
      ]);
      const changed = new Map<string, number>();
      for (const row of [
        ...sqlRows(interactionRows),
        ...sqlRows(listingRows),
        ...sqlRows(wantedRows),
      ]) {
        const profileId = asText(sqlField(row, "profile_id"));
        if (!profileId) continue;
        changed.set(
          profileId,
          Math.max(changed.get(profileId) ?? 0, asTime(sqlField(row, "changed_at"))),
        );
      }
      const ordered = [...changed.entries()].sort((a, b) => b[1] - a[1]);
      const staleRows = sqlRows(
        await runSql(RECOMMENDATION_SQL.staleProfiles, [
          model,
          RECOMMENDATION_WEIGHTS_VERSION,
          RECOMMENDATION_ALGORITHM_VERSION,
          scanLimit,
        ]),
      );
      for (const row of staleRows) {
        const profileId = asText(sqlField(row, "profile_id"));
        if (profileId && !changed.has(profileId)) ordered.push([profileId, Date.now()]);
      }
      const result: string[] = [];
      for (const [profileId, changedAt] of ordered) {
        const rows = sqlRows(await runSql(RECOMMENDATION_SQL.profileStatus, [profileId, model]));
        const computedAt = rows[0] ? asTime(sqlField(rows[0], "computed_at")) : 0;
        const stale =
          !rows[0] ||
          asText(sqlField(rows[0], "weights_version")) !== RECOMMENDATION_WEIGHTS_VERSION ||
          asText(sqlField(rows[0], "algorithm_version")) !== RECOMMENDATION_ALGORITHM_VERSION ||
          computedAt < Date.now() - 24 * 60 * 60 * 1_000;
        if (stale || computedAt < changedAt) result.push(profileId);
        if (result.length >= limit) break;
      }
      return result;
    },
    async enqueueProfileDirty(profileId, reason) {
      await runSql(RECOMMENDATION_SQL.enqueueProfileDirty, [
        newId("evt_"),
        profileId,
        JSON.stringify({ profileId, reason }),
        profileId,
      ]);
    },
  };
}
