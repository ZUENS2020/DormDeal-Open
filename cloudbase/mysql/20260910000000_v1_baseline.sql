-- DormDeal v1 baseline (CloudBase MySQL)
-- Forward-only. See FORWARD_FIX.md.

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) NOT NULL,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schools (
  id VARCHAR(32) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_schools_code (code),
  CONSTRAINT chk_schools_status CHECK (status IN ('active', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campuses (
  id VARCHAR(32) NOT NULL,
  school_id VARCHAR(32) NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(128) NOT NULL,
  geo JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_campuses_school_code (school_id, code),
  KEY idx_campuses_school (school_id),
  CONSTRAINT fk_campuses_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS profiles (
  id VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL,
  nickname VARCHAR(64) NULL,
  avatar_media_id VARCHAR(32) NULL,
  last_active_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_profiles_status (status),
  CONSTRAINT chk_profiles_status CHECK (status IN ('active', 'blocked', 'deleted'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wechat_identities (
  id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  appid VARCHAR(32) NOT NULL,
  openid_hmac CHAR(64) NOT NULL,
  openid_ciphertext VARBINARY(512) NULL,
  unionid_hmac CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_wechat_app_openid (appid, openid_hmac),
  KEY idx_wechat_profile (profile_id),
  CONSTRAINT fk_wechat_profile FOREIGN KEY (profile_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campus_identity_providers (
  id VARCHAR(32) NOT NULL,
  school_id VARCHAR(32) NOT NULL,
  type VARCHAR(32) NOT NULL,
  config_ref VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_cip_school (school_id),
  CONSTRAINT fk_cip_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT chk_cip_status CHECK (status IN ('active', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campus_verifications (
  id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  provider_id VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL,
  identity_type VARCHAR(32) NOT NULL,
  external_id_hmac CHAR(64) NULL,
  expires_at DATETIME(3) NULL,
  reviewed_by VARCHAR(32) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  pending_slot CHAR(1) GENERATED ALWAYS AS (IF(status = 'pending', '1', NULL)) STORED,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_cv_pending (profile_id, provider_id, pending_slot),
  KEY idx_cv_status (status, created_at),
  KEY idx_cv_profile (profile_id),
  CONSTRAINT fk_cv_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT fk_cv_provider FOREIGN KEY (provider_id) REFERENCES campus_identity_providers (id),
  CONSTRAINT chk_cv_status CHECK (status IN ('pending', 'approved', 'rejected', 'expired'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_accounts (
  auth_uid VARCHAR(64) NOT NULL,
  profile_id VARCHAR(32) NULL,
  role VARCHAR(24) NOT NULL,
  school_id VARCHAR(32) NULL,
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (auth_uid),
  KEY idx_admin_profile (profile_id),
  KEY idx_admin_school (school_id),
  CONSTRAINT fk_admin_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT fk_admin_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT chk_admin_role CHECK (role IN ('moderator', 'admin', 'superadmin')),
  CONSTRAINT chk_admin_status CHECK (status IN ('active', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS categories (
  id VARCHAR(32) NOT NULL,
  parent_id VARCHAR(32) NULL,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_categories_code (code),
  KEY idx_categories_parent (parent_id),
  CONSTRAINT fk_categories_parent FOREIGN KEY (parent_id) REFERENCES categories (id),
  CONSTRAINT chk_categories_status CHECK (status IN ('active', 'disabled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS category_attribute_definitions (
  id VARCHAR(32) NOT NULL,
  category_id VARCHAR(32) NOT NULL,
  attr_key VARCHAR(64) NOT NULL,
  value_type VARCHAR(24) NOT NULL,
  unit VARCHAR(24) NULL,
  filterable TINYINT(1) NOT NULL DEFAULT 0,
  required TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_cad_category_key (category_id, attr_key),
  CONSTRAINT fk_cad_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT chk_cad_value_type CHECK (value_type IN ('text', 'number', 'bool'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listings (
  id VARCHAR(32) NOT NULL,
  seller_id VARCHAR(32) NOT NULL,
  school_id VARCHAR(32) NOT NULL,
  campus_id VARCHAR(32) NULL,
  category_id VARCHAR(32) NULL,
  title VARCHAR(120) NOT NULL DEFAULT '',
  description TEXT NULL,
  price DECIMAL(12, 2) NULL,
  item_condition VARCHAR(24) NULL,
  status VARCHAR(32) NOT NULL,
  published_at DATETIME(3) NULL,
  version INT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_listings_seller_status (seller_id, status),
  KEY idx_listings_school_cat_status_price (school_id, category_id, status, price),
  KEY idx_listings_published (published_at, id),
  CONSTRAINT fk_listings_seller FOREIGN KEY (seller_id) REFERENCES profiles (id),
  CONSTRAINT fk_listings_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_listings_campus FOREIGN KEY (campus_id) REFERENCES campuses (id),
  CONSTRAINT fk_listings_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT chk_listings_status CHECK (status IN (
    'draft', 'ai_processing', 'needs_edit', 'awaiting_confirmation',
    'moderation_pending', 'active', 'reserved', 'sold', 'removed', 'expired', 'blocked'
  ))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listing_comments (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  author_id VARCHAR(32) NOT NULL,
  parent_id VARCHAR(32) NULL,
  status VARCHAR(24) NOT NULL,
  body TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_lc_listing (listing_id, created_at),
  CONSTRAINT fk_lc_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT fk_lc_author FOREIGN KEY (author_id) REFERENCES profiles (id),
  CONSTRAINT fk_lc_parent FOREIGN KEY (parent_id) REFERENCES listing_comments (id),
  CONSTRAINT chk_lc_status CHECK (status IN ('pending', 'visible', 'hidden', 'removed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listing_attributes (
  listing_id VARCHAR(32) NOT NULL,
  attribute_key VARCHAR(64) NOT NULL,
  value_text VARCHAR(512) NULL,
  value_number DECIMAL(18, 4) NULL,
  value_bool TINYINT(1) NULL,
  unit VARCHAR(24) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (listing_id, attribute_key),
  CONSTRAINT fk_la_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT chk_la_one_value CHECK (
    (value_text IS NOT NULL) + (value_number IS NOT NULL) + (value_bool IS NOT NULL) = 1
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listing_media (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  bucket_id VARCHAR(128) NOT NULL,
  object_path VARCHAR(512) NOT NULL,
  kind VARCHAR(24) NOT NULL,
  sort_order INT NOT NULL,
  moderation_status VARCHAR(24) NOT NULL,
  sha256 CHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_lm_listing_sort (listing_id, sort_order),
  UNIQUE KEY uk_lm_object (bucket_id, object_path),
  CONSTRAINT fk_lm_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT chk_lm_kind CHECK (kind IN ('image', 'video')),
  CONSTRAINT chk_lm_moderation CHECK (moderation_status IN ('pending', 'passed', 'rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wanted_requests (
  id VARCHAR(32) NOT NULL,
  buyer_id VARCHAR(32) NOT NULL,
  school_id VARCHAR(32) NOT NULL,
  campus_id VARCHAR(32) NULL,
  category_id VARCHAR(32) NULL,
  raw_text TEXT NOT NULL,
  target_price DECIMAL(12, 2) NULL,
  max_price DECIMAL(12, 2) NULL,
  status VARCHAR(32) NOT NULL,
  expires_at DATETIME(3) NULL,
  version INT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  deleted_at DATETIME(3) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_wanted_buyer_status (buyer_id, status),
  KEY idx_wanted_school_cat_status_price (school_id, category_id, status, max_price),
  CONSTRAINT fk_wanted_buyer FOREIGN KEY (buyer_id) REFERENCES profiles (id),
  CONSTRAINT fk_wanted_school FOREIGN KEY (school_id) REFERENCES schools (id),
  CONSTRAINT fk_wanted_campus FOREIGN KEY (campus_id) REFERENCES campuses (id),
  CONSTRAINT fk_wanted_category FOREIGN KEY (category_id) REFERENCES categories (id),
  CONSTRAINT chk_wanted_status CHECK (status IN (
    'draft', 'parsing', 'needs_edit', 'awaiting_confirmation',
    'active', 'fulfilled', 'cancelled', 'expired', 'blocked'
  ))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wanted_constraints (
  wanted_id VARCHAR(32) NOT NULL,
  attribute_key VARCHAR(64) NOT NULL,
  operator VARCHAR(16) NOT NULL,
  value_text VARCHAR(512) NULL,
  value_number DECIMAL(18, 4) NULL,
  value_bool TINYINT(1) NULL,
  is_hard TINYINT(1) NOT NULL DEFAULT 1,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (wanted_id, attribute_key, operator),
  CONSTRAINT fk_wc_wanted FOREIGN KEY (wanted_id) REFERENCES wanted_requests (id),
  CONSTRAINT chk_wc_operator CHECK (operator IN ('eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'contains')),
  CONSTRAINT chk_wc_one_value CHECK (
    (value_text IS NOT NULL) + (value_number IS NOT NULL) + (value_bool IS NOT NULL) = 1
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ai_jobs (
  id VARCHAR(32) NOT NULL,
  type VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32) NOT NULL,
  entity_id VARCHAR(32) NOT NULL,
  input_hash CHAR(64) NOT NULL,
  schema_version INT NOT NULL,
  provider VARCHAR(64) NOT NULL,
  model VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL,
  attempt INT NOT NULL DEFAULT 0,
  result_json JSON NULL,
  error_code VARCHAR(64) NULL,
  usage_json JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_ai_jobs_dedupe (type, input_hash, schema_version),
  KEY idx_ai_jobs_queue (status, created_at),
  CONSTRAINT chk_ai_jobs_status CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS entity_embeddings (
  entity_type VARCHAR(32) NOT NULL,
  entity_id VARCHAR(32) NOT NULL,
  model VARCHAR(64) NOT NULL,
  dimension INT NOT NULL,
  embedding JSON NOT NULL,
  content_hash CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (entity_type, entity_id, model)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(32) NOT NULL,
  wanted_id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL,
  score_total DECIMAL(6, 4) NOT NULL,
  score_hard DECIMAL(6, 4) NULL,
  score_semantic DECIMAL(6, 4) NULL,
  score_behavior DECIMAL(6, 4) NULL,
  reason_json JSON NULL,
  algorithm_version VARCHAR(32) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_matches_triple (wanted_id, listing_id, algorithm_version),
  KEY idx_matches_wanted (wanted_id, status),
  KEY idx_matches_listing (listing_id, status),
  CONSTRAINT fk_matches_wanted FOREIGN KEY (wanted_id) REFERENCES wanted_requests (id),
  CONSTRAINT fk_matches_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT chk_matches_status CHECK (status IN ('active', 'hidden', 'contacted', 'converted'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS interactions (
  id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(32) NOT NULL,
  action VARCHAR(32) NOT NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_interactions_profile_time (profile_id, created_at),
  KEY idx_interactions_target (target_type, target_id),
  CONSTRAINT fk_interactions_profile FOREIGN KEY (profile_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS favorites (
  profile_id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id, listing_id),
  KEY idx_favorites_listing (listing_id),
  CONSTRAINT fk_favorites_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT fk_favorites_listing FOREIGN KEY (listing_id) REFERENCES listings (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS view_history (
  profile_id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  last_viewed_at DATETIME(3) NOT NULL,
  view_count INT NOT NULL DEFAULT 1,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id, listing_id),
  CONSTRAINT fk_vh_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT fk_vh_listing FOREIGN KEY (listing_id) REFERENCES listings (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS im_contexts (
  id VARCHAR(32) NOT NULL,
  conversation_key VARCHAR(128) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  buyer_id VARCHAR(32) NOT NULL,
  seller_id VARCHAR(32) NOT NULL,
  status VARCHAR(24) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_im_listing_buyer (listing_id, buyer_id),
  UNIQUE KEY uk_im_conversation (conversation_key),
  KEY idx_im_seller (seller_id),
  CONSTRAINT fk_im_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT fk_im_buyer FOREIGN KEY (buyer_id) REFERENCES profiles (id),
  CONSTRAINT fk_im_seller FOREIGN KEY (seller_id) REFERENCES profiles (id),
  CONSTRAINT chk_im_status CHECK (status IN ('open', 'closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS offers (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  buyer_id VARCHAR(32) NOT NULL,
  seller_id VARCHAR(32) NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  status VARCHAR(24) NOT NULL,
  parent_offer_id VARCHAR(32) NULL,
  expires_at DATETIME(3) NULL,
  version INT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_offers_listing_status (listing_id, status),
  KEY idx_offers_buyer (buyer_id, status),
  CONSTRAINT fk_offers_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT fk_offers_buyer FOREIGN KEY (buyer_id) REFERENCES profiles (id),
  CONSTRAINT fk_offers_seller FOREIGN KEY (seller_id) REFERENCES profiles (id),
  CONSTRAINT fk_offers_parent FOREIGN KEY (parent_offer_id) REFERENCES offers (id),
  CONSTRAINT chk_offers_status CHECK (status IN ('proposed', 'countered', 'accepted', 'rejected', 'withdrawn', 'expired'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deals (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  buyer_id VARCHAR(32) NOT NULL,
  seller_id VARCHAR(32) NOT NULL,
  accepted_offer_id VARCHAR(32) NOT NULL,
  agreed_price DECIMAL(12, 2) NOT NULL,
  meeting_time DATETIME(3) NULL,
  meeting_place VARCHAR(255) NULL,
  status VARCHAR(24) NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_deals_listing_status (listing_id, status),
  KEY idx_deals_buyer (buyer_id),
  CONSTRAINT fk_deals_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT fk_deals_buyer FOREIGN KEY (buyer_id) REFERENCES profiles (id),
  CONSTRAINT fk_deals_seller FOREIGN KEY (seller_id) REFERENCES profiles (id),
  CONSTRAINT fk_deals_offer FOREIGN KEY (accepted_offer_id) REFERENCES offers (id),
  CONSTRAINT chk_deals_status CHECK (status IN (
    'proposed', 'accepted', 'payment_held', 'meeting', 'completed',
    'cancelled', 'disputed', 'refunded', 'expired'
  ))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS deal_events (
  id VARCHAR(32) NOT NULL,
  deal_id VARCHAR(32) NOT NULL,
  actor_id VARCHAR(32) NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  from_status VARCHAR(24) NULL,
  to_status VARCHAR(24) NULL,
  metadata JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_deal_events_deal (deal_id, created_at),
  CONSTRAINT fk_deal_events_deal FOREIGN KEY (deal_id) REFERENCES deals (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  type VARCHAR(64) NOT NULL,
  entity_type VARCHAR(32) NOT NULL,
  entity_id VARCHAR(32) NOT NULL,
  payload JSON NULL,
  read_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_notifications_unread (profile_id, read_at, created_at),
  CONSTRAINT fk_notifications_profile FOREIGN KEY (profile_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id VARCHAR(32) NOT NULL,
  notification_id VARCHAR(32) NOT NULL,
  channel VARCHAR(24) NOT NULL,
  status VARCHAR(24) NOT NULL,
  dedupe_key VARCHAR(128) NOT NULL,
  attempt INT NOT NULL DEFAULT 0,
  provider_message_id VARCHAR(128) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_nd_dedupe (dedupe_key),
  KEY idx_nd_notification (notification_id),
  CONSTRAINT fk_nd_notification FOREIGN KEY (notification_id) REFERENCES notifications (id),
  CONSTRAINT chk_nd_status CHECK (status IN ('pending', 'sent', 'failed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  id VARCHAR(32) NOT NULL,
  reporter_id VARCHAR(32) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(32) NOT NULL,
  reason VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL,
  assigned_to VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  pending_slot CHAR(1) GENERATED ALWAYS AS (IF(status = 'pending', '1', NULL)) STORED,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_reports_pending (reporter_id, target_type, target_id, pending_slot),
  KEY idx_reports_queue (status, created_at),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES profiles (id),
  CONSTRAINT chk_reports_status CHECK (status IN ('pending', 'reviewing', 'resolved', 'rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS moderation_results (
  id VARCHAR(32) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(32) NOT NULL,
  provider VARCHAR(64) NOT NULL,
  result VARCHAR(24) NOT NULL,
  labels JSON NULL,
  raw_ref VARCHAR(256) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_mr_target_time (target_type, target_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(32) NOT NULL,
  actor_type VARCHAR(24) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  before_json JSON NULL,
  after_json JSON NULL,
  request_id VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_audit_actor_time (actor_type, actor_id, created_at),
  KEY idx_audit_target_time (target_type, target_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS outbox_events (
  id VARCHAR(32) NOT NULL,
  event_type VARCHAR(64) NOT NULL,
  aggregate_type VARCHAR(32) NOT NULL,
  aggregate_id VARCHAR(32) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(24) NOT NULL,
  attempt INT NOT NULL DEFAULT 0,
  available_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  locked_until DATETIME(3) NULL,
  locked_by VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_outbox_queue (status, available_at, id),
  KEY idx_outbox_locked (status, locked_until),
  CONSTRAINT chk_outbox_status CHECK (status IN ('pending', 'processing', 'retry_wait', 'done', 'dead_letter'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS outbox_consumer_receipts (
  event_id VARCHAR(32) NOT NULL,
  consumer_id VARCHAR(64) NOT NULL,
  consumed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (event_id, consumer_id),
  CONSTRAINT fk_ocr_event FOREIGN KEY (event_id) REFERENCES outbox_events (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS idempotency_keys (
  scope VARCHAR(64) NOT NULL,
  actor_id VARCHAR(64) NOT NULL,
  idem_key VARCHAR(128) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  response_json JSON NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (scope, actor_id, idem_key),
  KEY idx_idem_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS feature_flags (
  flag_key VARCHAR(64) NOT NULL,
  school_id VARCHAR(32) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  config_json JSON NULL,
  updated_by VARCHAR(64) NOT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  school_key VARCHAR(32) GENERATED ALWAYS AS (IFNULL(school_id, '')) STORED,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (flag_key, school_key),
  KEY idx_ff_school (school_id),
  CONSTRAINT fk_ff_school FOREIGN KEY (school_id) REFERENCES schools (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO schools (id, code, name, status)
VALUES ('sch_xidian', 'xidian', '西安电子科技大学', 'active')
ON DUPLICATE KEY UPDATE name = VALUES(name), status = VALUES(status);

INSERT INTO campuses (id, school_id, code, name)
VALUES
  ('cmp_xidian_south', 'sch_xidian', 'south', '南校区'),
  ('cmp_xidian_north', 'sch_xidian', 'north', '北校区')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO schema_migrations (version)
VALUES ('20260910000000_v1_baseline')
ON DUPLICATE KEY UPDATE version = version;
