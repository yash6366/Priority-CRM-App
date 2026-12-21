CREATE TABLE records (
  id text PRIMARY KEY,
  kind text NOT NULL,
  data text NOT NULL,
  rev integer NOT NULL DEFAULT 1,
  updated bigint NOT NULL
);
CREATE INDEX kind_time ON records(kind, updated);
CREATE TABLE channels (
  name text PRIMARY KEY,
  account text NOT NULL,
  label text NOT NULL,
  secret text NOT NULL,
  verified bigint NOT NULL
);
CREATE TABLE actions (
  id text PRIMARY KEY,
  actor text NOT NULL,
  what text NOT NULL,
  at bigint NOT NULL,
  state text NOT NULL
);
CREATE TABLE call_reviews (
  call_id text PRIMARY KEY,
  version integer NOT NULL,
  data text NOT NULL,
  updated bigint NOT NULL
);
CREATE TABLE media (name text PRIMARY KEY, bytes bytea NOT NULL);
