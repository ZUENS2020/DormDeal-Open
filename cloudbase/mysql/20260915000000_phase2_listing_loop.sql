-- Phase 2 listing loop: seed categories, upload sessions, status history.
-- Forward-only. See FORWARD_FIX.md.

INSERT INTO categories (id, parent_id, code, name, status, sort_order, _openid)
VALUES
  ('cat_other', NULL, 'other', '其他', 'active', 90, ''),
  ('cat_digital', NULL, 'digital', '数码', 'active', 10, ''),
  ('cat_books', NULL, 'books', '教材书籍', 'active', 20, ''),
  ('cat_daily', NULL, 'daily', '日用', 'active', 30, ''),
  ('cat_apparel', NULL, 'apparel', '服饰', 'active', 40, ''),
  ('cat_beauty', NULL, 'beauty', '美妆护理', 'active', 50, '')
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  status = VALUES(status),
  sort_order = VALUES(sort_order);

CREATE TABLE IF NOT EXISTS media_upload_sessions (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  media_id VARCHAR(32) NOT NULL,
  mime VARCHAR(32) NOT NULL,
  max_bytes INT NOT NULL,
  object_path VARCHAR(512) NOT NULL,
  status VARCHAR(24) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  completed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_mus_media (media_id),
  KEY idx_mus_listing (listing_id, status),
  KEY idx_mus_expires (status, expires_at),
  CONSTRAINT fk_mus_listing FOREIGN KEY (listing_id) REFERENCES listings (id),
  CONSTRAINT fk_mus_profile FOREIGN KEY (profile_id) REFERENCES profiles (id),
  CONSTRAINT chk_mus_status CHECK (status IN ('pending', 'completed', 'expired', 'abandoned')),
  CONSTRAINT chk_mus_mime CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listing_status_history (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  from_status VARCHAR(32) NULL,
  to_status VARCHAR(32) NOT NULL,
  actor_id VARCHAR(32) NOT NULL,
  reason VARCHAR(128) NULL,
  request_id VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_lsh_listing_time (listing_id, created_at),
  CONSTRAINT fk_lsh_listing FOREIGN KEY (listing_id) REFERENCES listings (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO schema_migrations (version)
VALUES ('20260915000000_phase2_listing_loop')
ON DUPLICATE KEY UPDATE version = version;
