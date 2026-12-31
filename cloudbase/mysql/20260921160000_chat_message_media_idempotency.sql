-- Chat: clientMessageId idempotency + media kinds. MySQL remains message source of truth;
-- TIM delivery is async via outbox (chat.message.created).

ALTER TABLE chat_messages
  ADD COLUMN client_message_id VARCHAR(36) NOT NULL DEFAULT '' AFTER sender_id,
  ADD COLUMN kind VARCHAR(16) NOT NULL DEFAULT 'text' AFTER client_message_id,
  ADD COLUMN media_path VARCHAR(512) NULL AFTER body,
  ADD COLUMN media_name VARCHAR(128) NULL AFTER media_path,
  ADD COLUMN media_bytes INT UNSIGNED NULL AFTER media_name,
  ADD COLUMN mime VARCHAR(64) NULL AFTER media_bytes;

-- Backfill stable client ids for legacy rows (fits VARCHAR(36); msg_ + ULID = 30).
UPDATE chat_messages
SET client_message_id = id
WHERE client_message_id = '';

ALTER TABLE chat_messages
  ADD UNIQUE KEY uq_chat_sender_client (sender_id, client_message_id),
  ADD CONSTRAINT chk_chat_kind CHECK (kind IN ('text', 'image', 'file'));
