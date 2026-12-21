CREATE TABLE accounts (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  hash text NOT NULL,
  salt text NOT NULL,
  updated bigint NOT NULL
);
CREATE TABLE sessions (
  digest text PRIMARY KEY,
  who text NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires bigint NOT NULL
);
CREATE INDEX session_owner ON sessions(who);
CREATE TABLE access (
  slot text PRIMARY KEY,
  identity text NOT NULL,
  email text NOT NULL
);
