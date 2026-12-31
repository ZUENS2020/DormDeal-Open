export const RECOMMENDATION_SQL = {
  getPreference:
    "SELECT personalization_enabled FROM recommendation_preferences WHERE profile_id = ? LIMIT 1",
  setPreference:
    "INSERT INTO recommendation_preferences (profile_id, personalization_enabled, _openid) VALUES (?, ?, '') ON DUPLICATE KEY UPDATE personalization_enabled = VALUES(personalization_enabled)",
  isFavorite: "SELECT listing_id FROM favorites WHERE profile_id = ? AND listing_id = ? LIMIT 1",
  insertFavorite:
    "INSERT IGNORE INTO favorites (profile_id, listing_id, _openid) VALUES (?, ?, '')",
  deleteFavorite: "DELETE FROM favorites WHERE profile_id = ? AND listing_id = ?",
  listFavorites:
    "SELECT profile_id, listing_id, created_at FROM favorites WHERE profile_id = ? ORDER BY created_at DESC, listing_id DESC LIMIT ?",
  countFavorites: "SELECT COUNT(*) AS cnt FROM favorites WHERE profile_id = ?",
  upsertHistory:
    "INSERT INTO view_history (profile_id, listing_id, last_viewed_at, view_count, _openid) VALUES (?, ?, ?, 1, '') ON DUPLICATE KEY UPDATE last_viewed_at = VALUES(last_viewed_at), view_count = view_count + 1",
  listHistory:
    "SELECT profile_id, listing_id, last_viewed_at, view_count FROM view_history WHERE profile_id = ? ORDER BY last_viewed_at DESC, listing_id DESC LIMIT ?",
  countHistory: "SELECT COUNT(*) AS cnt FROM view_history WHERE profile_id = ?",
  deleteImplicitInteractions:
    "DELETE FROM interactions WHERE profile_id = ? AND action IN ('view', 'search_click')",
  deleteHistory: "DELETE FROM view_history WHERE profile_id = ?",
  insertInteraction:
    "INSERT INTO interactions (id, profile_id, target_type, target_id, action, metadata, created_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, '')",
  listRecentInteractions:
    "SELECT id, profile_id, target_type, target_id, action, metadata, created_at FROM interactions WHERE profile_id = ? AND created_at >= ? ORDER BY created_at DESC, id DESC LIMIT ?",
  hiddenTargetIds:
    "SELECT DISTINCT target_id FROM interactions WHERE profile_id = ? AND target_type = ? AND action = 'hide' AND created_at >= ?",
  getProfile: "SELECT * FROM recommendation_profiles WHERE profile_id = ? AND model = ? LIMIT 1",
  upsertProfile:
    "INSERT INTO recommendation_profiles (profile_id, model, dimension, demand_short_embedding, demand_long_embedding, negative_embedding, supply_embedding, demand_price_p25, demand_price_median, demand_price_p75, supply_price_p25, supply_price_median, supply_price_p75, short_source_count, long_source_count, negative_source_count, supply_source_count, weights_version, algorithm_version, last_interaction_at, computed_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE dimension = VALUES(dimension), demand_short_embedding = VALUES(demand_short_embedding), demand_long_embedding = VALUES(demand_long_embedding), negative_embedding = VALUES(negative_embedding), supply_embedding = VALUES(supply_embedding), demand_price_p25 = VALUES(demand_price_p25), demand_price_median = VALUES(demand_price_median), demand_price_p75 = VALUES(demand_price_p75), supply_price_p25 = VALUES(supply_price_p25), supply_price_median = VALUES(supply_price_median), supply_price_p75 = VALUES(supply_price_p75), short_source_count = VALUES(short_source_count), long_source_count = VALUES(long_source_count), negative_source_count = VALUES(negative_source_count), supply_source_count = VALUES(supply_source_count), weights_version = VALUES(weights_version), algorithm_version = VALUES(algorithm_version), last_interaction_at = VALUES(last_interaction_at), computed_at = VALUES(computed_at)",
  candidateInteractionProfiles:
    "SELECT i.profile_id, MAX(i.created_at) AS changed_at FROM interactions i LEFT JOIN recommendation_preferences rp ON rp.profile_id = i.profile_id WHERE IFNULL(rp.personalization_enabled, 1) = 1 GROUP BY i.profile_id ORDER BY changed_at DESC LIMIT ?",
  candidateListingProfiles:
    "SELECT l.seller_id AS profile_id, MAX(l.updated_at) AS changed_at FROM listings l LEFT JOIN recommendation_preferences rp ON rp.profile_id = l.seller_id WHERE l.status = 'active' AND IFNULL(rp.personalization_enabled, 1) = 1 GROUP BY l.seller_id ORDER BY changed_at DESC LIMIT ?",
  candidateWantedProfiles:
    "SELECT w.buyer_id AS profile_id, MAX(w.updated_at) AS changed_at FROM wanted_requests w LEFT JOIN recommendation_preferences rp ON rp.profile_id = w.buyer_id WHERE w.status = 'active' AND IFNULL(rp.personalization_enabled, 1) = 1 GROUP BY w.buyer_id ORDER BY changed_at DESC LIMIT ?",
  staleProfiles:
    "SELECT p.profile_id, p.computed_at FROM recommendation_profiles p LEFT JOIN recommendation_preferences rp ON rp.profile_id = p.profile_id WHERE p.model = ? AND IFNULL(rp.personalization_enabled, 1) = 1 AND (p.computed_at < DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 24 HOUR) OR p.weights_version <> ? OR p.algorithm_version <> ?) ORDER BY p.computed_at ASC LIMIT ?",
  profileStatus:
    "SELECT computed_at, weights_version, algorithm_version FROM recommendation_profiles WHERE profile_id = ? AND model = ? LIMIT 1",
  enqueueProfileDirty:
    "INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) SELECT ?, 'recommendation.profile.dirty', 'profile', ?, ?, 'pending', 0, CURRENT_TIMESTAMP(3), '' WHERE NOT EXISTS (SELECT 1 FROM outbox_events WHERE event_type = 'recommendation.profile.dirty' AND aggregate_id = ? AND status IN ('pending', 'retry_wait'))",
} as const;
