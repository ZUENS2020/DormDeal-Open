-- Additive lifecycle state; old dual-confirm deals remain readable.
ALTER TABLE deals
  ADD COLUMN buyer_completed_at DATETIME(3) NULL,
  ADD COLUMN seller_completed_at DATETIME(3) NULL,
  ADD COLUMN expires_at DATETIME(3) NULL,
  ADD COLUMN last_command_id VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN pending_event JSON NULL,
  ADD INDEX idx_deals_expiry (status, expires_at);
-- Existing accepted deals get a bounded handoff window; disputed/terminal rows do not expire.
UPDATE deals SET expires_at = TIMESTAMPADD(DAY, 7, UTC_TIMESTAMP(3))
WHERE status = 'accepted' AND expires_at IS NULL;
