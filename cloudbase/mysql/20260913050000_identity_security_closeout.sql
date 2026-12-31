-- Phase 1 identity security closeout.
-- Forward-only: version OpenID HMACs and fail closed for approved verifications without an expiry.

CREATE TABLE IF NOT EXISTS identity_hmac_keys (
  key_version VARCHAR(32) NOT NULL,
  secret_fingerprint CHAR(64) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (key_version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE wechat_identities
  ADD COLUMN openid_hmac_key_version VARCHAR(32) NOT NULL DEFAULT 'v1' AFTER openid_hmac;

ALTER TABLE wechat_identities
  ADD KEY idx_wechat_hmac_key_version (openid_hmac_key_version);

UPDATE campus_verifications
SET status = 'expired'
WHERE status = 'approved' AND expires_at IS NULL;

ALTER TABLE campus_verifications
  ADD CONSTRAINT chk_cv_approved_expiry
  CHECK (status <> 'approved' OR expires_at IS NOT NULL);

INSERT INTO schema_migrations (version)
VALUES ('20260913050000_identity_security_closeout')
ON DUPLICATE KEY UPDATE version = version;
