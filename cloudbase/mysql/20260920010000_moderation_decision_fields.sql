-- Persist full AI / admin moderation conclusions for human re-review.

ALTER TABLE moderation_results
  ADD COLUMN severity VARCHAR(16) NULL AFTER labels,
  ADD COLUMN confidence DECIMAL(4,3) NULL AFTER severity,
  ADD COLUMN message VARCHAR(512) NULL AFTER confidence,
  ADD COLUMN provider_request_id VARCHAR(64) NULL AFTER message,
  ADD COLUMN decision_json JSON NULL AFTER provider_request_id,
  ADD COLUMN model_output TEXT NULL AFTER decision_json;
