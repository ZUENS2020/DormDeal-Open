CREATE TABLE IF NOT EXISTS probe_identities (
  id VARCHAR(64) NOT NULL,
  openid_hmac CHAR(64) NOT NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_openid_hmac (openid_hmac)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
