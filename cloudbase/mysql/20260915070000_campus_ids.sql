-- Phase 4 campus identity: Xidian IDS / CAS.
-- Forward-only. School-unapproved CAS field names stay in env, not in this file.

ALTER TABLE campus_verifications
  ADD COLUMN legal_name_ciphertext TEXT NULL AFTER external_id_hmac;

ALTER TABLE campus_verifications
  ADD COLUMN bound_at DATETIME(3) NULL AFTER legal_name_ciphertext;

ALTER TABLE campus_verifications
  ADD COLUMN unbound_at DATETIME(3) NULL AFTER bound_at;

ALTER TABLE campus_verifications
  ADD COLUMN campus_uid_hmac_key_version VARCHAR(32) NULL AFTER unbound_at;

ALTER TABLE campus_verifications
  DROP CHECK chk_cv_status;

ALTER TABLE campus_verifications
  ADD CONSTRAINT chk_cv_status CHECK (status IN ('pending', 'approved', 'rejected', 'expired', 'revoked'));

ALTER TABLE campus_verifications
  ADD COLUMN approved_hmac_slot CHAR(64) GENERATED ALWAYS AS (
    IF(status = 'approved', external_id_hmac, NULL)
  ) STORED AFTER pending_slot;

ALTER TABLE campus_verifications
  ADD COLUMN approved_profile_slot CHAR(1) GENERATED ALWAYS AS (
    IF(status = 'approved', '1', NULL)
  ) STORED AFTER approved_hmac_slot;

ALTER TABLE campus_verifications
  ADD UNIQUE KEY uk_cv_approved_hmac (provider_id, approved_hmac_slot);

ALTER TABLE campus_verifications
  ADD UNIQUE KEY uk_cv_approved_profile (profile_id, approved_profile_slot);

CREATE TABLE IF NOT EXISTS campus_ids_states (
  nonce CHAR(32) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  intent VARCHAR(16) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  consumed_at DATETIME(3) NOT NULL DEFAULT '1000-01-01 00:00:00',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (nonce),
  KEY idx_cids_profile (profile_id),
  CONSTRAINT chk_cids_intent CHECK (intent IN ('bind', 'unbind'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS campus_ids_tickets (
  ticket_hmac CHAR(64) NOT NULL,
  consumed_at DATETIME(3) NOT NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (ticket_hmac)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO campus_identity_providers (id, school_id, type, config_ref, status)
VALUES ('cip_xidian_ids', 'sch_xidian', 'xidian_ids', 'env:IDS_CAS', 'active')
ON DUPLICATE KEY UPDATE type = VALUES(type), config_ref = VALUES(config_ref), status = VALUES(status);

INSERT INTO schema_migrations (version)
VALUES ('20260915070000_campus_ids')
ON DUPLICATE KEY UPDATE version = version;
