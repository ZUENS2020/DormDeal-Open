-- Phase 2: BFF 会话消息 + 双方确认锁定（无前台款项）。
-- deals.accepted_offer_id 改为可空：当前不走 Offer 议价，成交锁定不创建出价行。

ALTER TABLE im_contexts
  ADD COLUMN buyer_confirmed_at DATETIME(3) NULL AFTER status,
  ADD COLUMN seller_confirmed_at DATETIME(3) NULL AFTER buyer_confirmed_at,
  ADD COLUMN deal_id VARCHAR(32) NOT NULL DEFAULT '' AFTER seller_confirmed_at;

ALTER TABLE deals
  MODIFY COLUMN accepted_offer_id VARCHAR(32) NULL;

CREATE TABLE IF NOT EXISTS chat_messages (
  id VARCHAR(32) NOT NULL,
  context_id VARCHAR(32) NOT NULL,
  sender_id VARCHAR(32) NOT NULL,
  body VARCHAR(500) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  _openid VARCHAR(64) NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_chat_context_created (context_id, created_at, id),
  CONSTRAINT fk_chat_context FOREIGN KEY (context_id) REFERENCES im_contexts (id),
  CONSTRAINT fk_chat_sender FOREIGN KEY (sender_id) REFERENCES profiles (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
