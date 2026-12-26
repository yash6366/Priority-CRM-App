-- Recordings of calls that employees make with their own phone. Additive: no row is changed.
-- Large recordings arrive in parts, so an interrupted upload goes on where it stopped. Parts disappear once joined.
CREATE TABLE recording_parts (
  call_id text NOT NULL,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  sha256 text NOT NULL,
  part_n integer NOT NULL CHECK (part_n BETWEEN 0 AND 63),
  size_n integer NOT NULL,
  created_at bigint NOT NULL,
  PRIMARY KEY (call_id, sha256, part_n)
);
CREATE INDEX recording_parts_age ON recording_parts(created_at);
-- One recording belongs to one call. Installations that already hold the same file twice start normally; the server
-- still refuses new ones.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM call_reviews WHERE data::jsonb->'audio'->>'sha256' IS NOT NULL GROUP BY data::jsonb->'audio'->>'sha256' HAVING count(*)>1) THEN
    CREATE UNIQUE INDEX call_reviews_audio ON call_reviews((data::jsonb->'audio'->>'sha256')) WHERE data::jsonb->'audio'->>'sha256' IS NOT NULL;
  END IF;
END;
$$;
