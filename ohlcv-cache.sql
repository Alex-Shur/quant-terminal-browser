-- Both proxies store the original HTTP body. Timestamps are Unix milliseconds.
PRAGMA busy_timeout = 150;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS ohlcv_pages (
  cache_key TEXT PRIMARY KEY,
  stored INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  gzip INTEGER NOT NULL,
  body BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS ohlcv_expiry ON ohlcv_pages(expires);
-- Extend still-valid one-day history from the original write time, excluding live pages.
UPDATE ohlcv_pages SET expires = stored + 7 * 86400000
WHERE cache_key NOT LIKE 'bond:%' AND expires - stored = 86400000 AND expires > (julianday('now') - 2440587.5) * 86400000;
CREATE TRIGGER IF NOT EXISTS ohlcv_expire AFTER INSERT ON ohlcv_pages
BEGIN
  DELETE FROM ohlcv_pages WHERE expires <= NEW.stored;
END;
-- Reuse freed pages. Evict in batches when allocated data exceeds 128 MiB.
CREATE TRIGGER IF NOT EXISTS ohlcv_trim AFTER INSERT ON ohlcv_pages
WHEN (SELECT (page_count - freelist_count) * page_size
      FROM pragma_page_count, pragma_freelist_count, pragma_page_size) > 134217728
BEGIN
  DELETE FROM ohlcv_pages WHERE rowid IN (
    SELECT rowid FROM ohlcv_pages WHERE rowid != NEW.rowid ORDER BY expires LIMIT 64
  );
END;
