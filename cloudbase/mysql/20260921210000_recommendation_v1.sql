-- rec-v1: user recommendation profiles and per-profile personalization choice.
-- Forward-only; vectors reuse the packed-float representation used by entity_embeddings.

CREATE TABLE IF NOT EXISTS recommendation_preferences (
  profile_id VARCHAR(32) NOT NULL,
  personalization_enabled TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id),
  CONSTRAINT fk_rec_pref_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT chk_rec_pref_enabled CHECK (personalization_enabled IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS recommendation_profiles (
  profile_id VARCHAR(32) NOT NULL,
  model VARCHAR(64) NOT NULL,
  dimension INT NOT NULL,
  demand_short_embedding JSON NULL,
  demand_long_embedding JSON NULL,
  negative_embedding JSON NULL,
  supply_embedding JSON NULL,
  demand_price_p25 DECIMAL(10, 2) NULL,
  demand_price_median DECIMAL(10, 2) NULL,
  demand_price_p75 DECIMAL(10, 2) NULL,
  supply_price_p25 DECIMAL(10, 2) NULL,
  supply_price_median DECIMAL(10, 2) NULL,
  supply_price_p75 DECIMAL(10, 2) NULL,
  short_source_count INT NOT NULL DEFAULT 0,
  long_source_count INT NOT NULL DEFAULT 0,
  negative_source_count INT NOT NULL DEFAULT 0,
  supply_source_count INT NOT NULL DEFAULT 0,
  weights_version VARCHAR(32) NOT NULL,
  algorithm_version VARCHAR(32) NOT NULL,
  last_interaction_at DATETIME(3) NULL,
  computed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id, model),
  KEY idx_rec_profiles_computed (computed_at),
  CONSTRAINT fk_rec_profile_profile FOREIGN KEY (profile_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE interactions
  ADD KEY idx_interactions_profile_action_time (profile_id, action, created_at);

ALTER TABLE view_history
  ADD KEY idx_view_history_profile_time (profile_id, last_viewed_at);

INSERT INTO schema_migrations (version)
VALUES ('20260921210000_recommendation_v1')
ON DUPLICATE KEY UPDATE version = version;
