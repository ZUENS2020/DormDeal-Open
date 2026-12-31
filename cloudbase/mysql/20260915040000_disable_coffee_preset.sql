-- Price presets on the listing composer are numeric only. Disable the leftover
-- "送咖啡" phrase chip without dropping the row. See FORWARD_FIX.md.

UPDATE school_places
SET status = 'disabled'
WHERE id = 'plc_pp_coffee' AND kind = 'price_preset';

INSERT INTO schema_migrations (version)
VALUES ('20260915040000_disable_coffee_preset')
ON DUPLICATE KEY UPDATE version = version;
