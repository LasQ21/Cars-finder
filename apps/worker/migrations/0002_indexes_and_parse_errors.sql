-- Watchdog and /status count recent listings by first_seen_at.
CREATE INDEX idx_listings_first_seen ON listings(first_seen_at);
-- Last time the collector reported a search-page parse error (site markup changed).
ALTER TABLE collector_heartbeat ADD COLUMN last_parse_error_at TEXT;
