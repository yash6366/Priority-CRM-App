CREATE TABLE IF NOT EXISTS rate_limits (
  bucket text PRIMARY KEY,
  window_start bigint NOT NULL,
  count integer NOT NULL,
  updated bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_updated ON rate_limits(updated);
