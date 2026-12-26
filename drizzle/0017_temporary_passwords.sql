-- Temporary passwords replace one-time codes. An account with a time here still has the password an admin gave it. After
-- that time it is locked until an admin gives a new one. Existing accounts have none and stay as they are.
ALTER TABLE accounts ADD COLUMN temporary_until bigint;
-- Codes were valid for 30 minutes, so nothing of value is in this table.
DROP TABLE passes;
