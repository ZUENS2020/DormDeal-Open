-- Wanted publish fields: title, meetup spot, optional reference photos.
-- Forward-only. See FORWARD_FIX.md.

ALTER TABLE wanted_requests
  ADD COLUMN title VARCHAR(80) NOT NULL DEFAULT '' AFTER category_id;

ALTER TABLE wanted_requests
  ADD COLUMN meetup_spot_id VARCHAR(32) NULL AFTER campus_id;

ALTER TABLE wanted_requests
  ADD CONSTRAINT fk_wanted_meetup_spot FOREIGN KEY (meetup_spot_id) REFERENCES school_places (id);

CREATE TABLE IF NOT EXISTS wanted_media (
  id VARCHAR(32) NOT NULL,
  wanted_id VARCHAR(32) NOT NULL,
  bucket_id VARCHAR(64) NOT NULL,
  object_path VARCHAR(512) NOT NULL,
  kind VARCHAR(16) NOT NULL,
  sort_order INT NOT NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  UNIQUE KEY uk_wm_wanted_sort (wanted_id, sort_order),
  CONSTRAINT fk_wm_wanted FOREIGN KEY (wanted_id) REFERENCES wanted_requests (id),
  CONSTRAINT chk_wm_kind CHECK (kind IN ('image', 'video'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO schema_migrations (version)
VALUES ('20260915080000_wanted_publish')
ON DUPLICATE KEY UPDATE version = version;
