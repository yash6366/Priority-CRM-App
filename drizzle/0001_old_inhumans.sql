CREATE TABLE passes (
  who text PRIMARY KEY,
  digest text NOT NULL UNIQUE,
  email text NOT NULL,
  expires bigint NOT NULL
);
