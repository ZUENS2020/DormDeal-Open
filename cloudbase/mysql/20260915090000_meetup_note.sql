-- Free-text meetup note on listings and wanted requests.
-- Catalog meetup spots stay for admin maps; publish UI now lets users type and save their own places.

ALTER TABLE listings
  ADD COLUMN meetup_note VARCHAR(80) NOT NULL DEFAULT '' AFTER meetup_spot_id;

ALTER TABLE wanted_requests
  ADD COLUMN meetup_note VARCHAR(80) NOT NULL DEFAULT '' AFTER meetup_spot_id;

INSERT INTO schema_migrations (version)
VALUES ('20260915090000_meetup_note')
ON DUPLICATE KEY UPDATE version = version;
