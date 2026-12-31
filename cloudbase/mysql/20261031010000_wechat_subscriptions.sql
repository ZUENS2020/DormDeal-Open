-- Server-only encrypted receiver mapping; no raw OpenID in business keys or event payloads.
CREATE TABLE IF NOT EXISTS wechat_subscriptions (
  profile_id VARCHAR(32) NOT NULL,
  kind VARCHAR(24) NOT NULL,
  template_id VARCHAR(128) NOT NULL,
  status VARCHAR(16) NOT NULL,
  receiver_ciphertext VARCHAR(512) NOT NULL,
  next_send_at DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (profile_id, kind),
  CONSTRAINT fk_subscription_profile FOREIGN KEY (profile_id) REFERENCES profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS wechat_subscription_deliveries (
  id VARCHAR(32) NOT NULL,
  event_id VARCHAR(64) NOT NULL,
  profile_id VARCHAR(32) NOT NULL,
  kind VARCHAR(24) NOT NULL,
  payload JSON NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending',
  attempt INT NOT NULL DEFAULT 0,
  lease_token VARCHAR(32) NULL,
  available_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  provider_code VARCHAR(32) NULL,
  reason VARCHAR(64) NULL,
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY(id),
  UNIQUE KEY uk_subscription_event (event_id, profile_id, kind),
  KEY idx_subscription_due (status, available_at),
  CONSTRAINT fk_subscription_delivery_profile FOREIGN KEY(profile_id) REFERENCES profiles(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
