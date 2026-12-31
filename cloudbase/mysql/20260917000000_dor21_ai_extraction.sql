-- DOR-21: persist the immutable extraction input and field-adoption telemetry.
-- Forward-only: existing ai_jobs are retained, and failed extraction always returns the Listing to needs_edit.

ALTER TABLE ai_jobs
  ADD COLUMN input_json JSON NULL AFTER input_hash;

CREATE TABLE IF NOT EXISTS ai_job_field_adoptions (
  ai_job_id VARCHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  field_key VARCHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (ai_job_id, profile_id, field_key),
  KEY idx_ai_job_field_adoptions_profile_created (profile_id, created_at),
  CONSTRAINT fk_ai_job_field_adoptions_job FOREIGN KEY (ai_job_id) REFERENCES ai_jobs (id),
  CONSTRAINT fk_ai_job_field_adoptions_profile FOREIGN KEY (profile_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
