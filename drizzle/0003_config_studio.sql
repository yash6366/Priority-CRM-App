CREATE TABLE IF NOT EXISTS automation_runs (
  id text PRIMARY KEY,
  rule_id text NOT NULL,
  record_id text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  status text NOT NULL,
  detail text NOT NULL DEFAULT '',
  executed_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS automation_runs_time ON automation_runs(executed_at DESC);

CREATE TABLE IF NOT EXISTS import_jobs (
  id text PRIMARY KEY,
  actor text NOT NULL,
  kind text NOT NULL,
  filename text NOT NULL DEFAULT '',
  total_rows integer NOT NULL DEFAULT 0,
  imported_rows integer NOT NULL DEFAULT 0,
  skipped_rows integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  created_at bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS import_jobs_time ON import_jobs(created_at DESC);
