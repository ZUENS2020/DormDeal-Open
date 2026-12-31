-- Phase 2 listing loop follow-up: persist publish feedback on listings.
-- Forward-only. See FORWARD_FIX.md.

ALTER TABLE listings
  ADD COLUMN feedback VARCHAR(24) NOT NULL DEFAULT 'none' AFTER version;

ALTER TABLE listings
  ADD COLUMN feedback_message VARCHAR(255) NULL AFTER feedback;

ALTER TABLE listings
  ADD CONSTRAINT chk_listings_feedback
  CHECK (feedback IN ('none', 'needs_edit', 'manual_review', 'blocked'));

INSERT INTO schema_migrations (version)
VALUES ('20260915010000_listing_feedback')
ON DUPLICATE KEY UPDATE version = version;
