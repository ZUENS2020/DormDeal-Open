-- DOR-34: worker expiry sweep and accepted-offer deal lookup.
-- Forward-only, no data backfill. Existing rows and nullable offer IDs are retained.
ALTER TABLE offers ADD INDEX idx_offers_status_expires (status, expires_at);
ALTER TABLE deals ADD INDEX idx_deals_accepted_offer (accepted_offer_id);
