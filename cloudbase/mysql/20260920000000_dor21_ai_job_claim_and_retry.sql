-- DOR-21 follow-up: only active extraction jobs are de-duplicated, and
-- workers claim queued jobs atomically with a one-time token.

ALTER TABLE ai_jobs
  DROP INDEX uk_ai_jobs_dedupe,
  ADD COLUMN profile_id VARCHAR(32) NULL AFTER entity_id,
  ADD COLUMN active_input_hash CHAR(64)
    GENERATED ALWAYS AS (CASE WHEN status IN ('queued', 'running') THEN input_hash ELSE NULL END) STORED
    AFTER input_hash,
  ADD COLUMN claim_token CHAR(32) NULL AFTER error_code,
  ADD UNIQUE KEY uk_ai_jobs_active_dedupe (type, active_input_hash, schema_version),
  ADD KEY idx_ai_jobs_claim_token (claim_token);

-- `_openid` is a platform-reserved compatibility column, not a business key.
-- Backfill PR-era rows that temporarily stored the Profile ID there, then keep
-- all new ownership checks on the explicit profile_id column.
UPDATE ai_jobs
SET profile_id = COALESCE(
  NULLIF(JSON_UNQUOTE(JSON_EXTRACT(input_json, '$.profileId')), ''),
  NULLIF(_openid, ''),
  ''
)
WHERE profile_id IS NULL;

ALTER TABLE ai_jobs
  MODIFY COLUMN profile_id VARCHAR(32) NOT NULL,
  ADD KEY idx_ai_jobs_profile_created (profile_id, created_at);

UPDATE ai_jobs SET _openid = '' WHERE _openid <> '';
