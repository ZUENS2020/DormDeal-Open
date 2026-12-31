-- Publish no longer uses building / meetup / college / feed / quick / price presets.
-- Keep the rows, stop serving them. See FORWARD_FIX.md.

UPDATE school_places
SET status = 'disabled'
WHERE status = 'active';

INSERT INTO schema_migrations (version)
VALUES ('20260918180000_disable_place_presets')
ON DUPLICATE KEY UPDATE version = version;
