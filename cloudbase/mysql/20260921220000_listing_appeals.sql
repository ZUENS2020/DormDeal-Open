-- Listing appeals: seller challenges needs_edit / blocked decisions.

CREATE TABLE IF NOT EXISTS listing_appeals (
  id VARCHAR(32) NOT NULL,
  listing_id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  reason VARCHAR(32) NOT NULL,
  detail VARCHAR(500) NULL,
  status VARCHAR(24) NOT NULL,
  decision_reason VARCHAR(200) NULL,
  decided_by VARCHAR(32) NULL,
  decided_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  pending_slot CHAR(32)
    GENERATED ALWAYS AS (CASE WHEN status = 'pending' THEN listing_id ELSE NULL END) STORED,
  PRIMARY KEY (id),
  UNIQUE KEY uk_listing_appeals_pending (pending_slot),
  KEY idx_listing_appeals_listing (listing_id, created_at),
  KEY idx_listing_appeals_status (status, created_at),
  CONSTRAINT chk_listing_appeals_status CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT chk_listing_appeals_reason CHECK (reason IN ('misjudged', 'already_fixed', 'other'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
