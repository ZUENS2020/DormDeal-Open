-- 求购会话：im_contexts 可挂 wanted；双方确认后 wanted 进入 reserved。
-- deals.listing_id 改为可空，并增加 wanted_id，锁定求购时不挂闲置帖。

ALTER TABLE im_contexts
  MODIFY COLUMN listing_id VARCHAR(32) NULL,
  ADD COLUMN wanted_id VARCHAR(32) NULL AFTER listing_id;

ALTER TABLE im_contexts
  ADD UNIQUE KEY uk_im_wanted_seller (wanted_id, seller_id),
  ADD KEY idx_im_wanted (wanted_id),
  ADD CONSTRAINT fk_im_wanted FOREIGN KEY (wanted_id) REFERENCES wanted_requests (id),
  ADD CONSTRAINT chk_im_subject CHECK (
    (listing_id IS NOT NULL AND wanted_id IS NULL)
    OR (listing_id IS NULL AND wanted_id IS NOT NULL)
  );

ALTER TABLE deals
  MODIFY COLUMN listing_id VARCHAR(32) NULL,
  ADD COLUMN wanted_id VARCHAR(32) NULL AFTER listing_id;

ALTER TABLE deals
  ADD KEY idx_deals_wanted (wanted_id),
  ADD CONSTRAINT fk_deals_wanted FOREIGN KEY (wanted_id) REFERENCES wanted_requests (id),
  ADD CONSTRAINT chk_deal_subject CHECK (
    (listing_id IS NOT NULL AND wanted_id IS NULL)
    OR (listing_id IS NULL AND wanted_id IS NOT NULL)
  );

ALTER TABLE wanted_requests
  DROP CHECK chk_wanted_status;

ALTER TABLE wanted_requests
  ADD CONSTRAINT chk_wanted_status CHECK (status IN (
    'draft', 'parsing', 'needs_edit', 'awaiting_confirmation',
    'active', 'reserved', 'fulfilled', 'cancelled', 'expired', 'blocked'
  ));
