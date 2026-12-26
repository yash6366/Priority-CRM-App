-- Priority Voice Engine. Additive: no existing row is changed or removed.
-- Conventions as in 0008. cost_milli_n columns are thousandths of a paisa.

ALTER TABLE voice_providers DROP CONSTRAINT voice_providers_kind_check;
ALTER TABLE voice_providers ADD CONSTRAINT voice_providers_kind_check CHECK (kind IN ('telephony','stt','llm','tts','embedding'));
-- What the owner says the service charges: perMinute, perThousandCharacters, perMillionIn, perMillionOut (paise).
ALTER TABLE voice_providers ADD COLUMN rates jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE voice_agents ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE voice_agent_settings ADD COLUMN daily_spend_minor bigint NOT NULL DEFAULT 0 CHECK (daily_spend_minor >= 0);

-- One conversation with the voice engine that is not a phone call.
CREATE TABLE voice_sessions (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  agent_id text NOT NULL,
  agent_version integer NOT NULL,
  lead_id text REFERENCES records(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('waiting','active','ended','failed')),
  token_hash text,
  token_expires_at bigint NOT NULL,
  language text NOT NULL,
  providers jsonb NOT NULL,
  turns jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  outcome text NOT NULL DEFAULT '',
  end_reason text NOT NULL DEFAULT '',
  seconds integer NOT NULL DEFAULT 0,
  saved boolean NOT NULL DEFAULT false,
  review_note text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  started_at bigint,
  ended_at bigint,
  expires_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX voice_sessions_ws ON voice_sessions(workspace_id, created_at DESC);
CREATE TRIGGER voice_sessions_ws_check BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_sessions FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();

-- Every action an agent asked for, whether it was allowed or not.
CREATE TABLE voice_tool_calls (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  conversation text NOT NULL,
  lead_id text,
  name text NOT NULL,
  request_key text NOT NULL,
  arguments jsonb NOT NULL,
  result jsonb NOT NULL DEFAULT '{}'::jsonb,
  ok boolean NOT NULL DEFAULT false,
  applied boolean NOT NULL DEFAULT false,
  at bigint NOT NULL,
  UNIQUE (conversation, request_key)
);
CREATE INDEX voice_tool_calls_ws ON voice_tool_calls(workspace_id, at DESC);

-- Speech and language usage by connection, for playground sessions and live calls.
CREATE TABLE voice_ai_usage (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  provider_id text NOT NULL,
  agent_id text,
  conversation text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('playground','live','service')),
  kind text NOT NULL CHECK (kind IN ('stt','llm','tts','embedding')),
  seconds_n numeric NOT NULL DEFAULT 0,
  characters_n bigint NOT NULL DEFAULT 0,
  tokens_in_n bigint NOT NULL DEFAULT 0,
  tokens_out_n bigint NOT NULL DEFAULT 0,
  cost_milli_n bigint NOT NULL DEFAULT 0,
  cost_source text NOT NULL CHECK (cost_source IN ('estimate','confirmed','none')),
  period text NOT NULL,
  at bigint NOT NULL,
  UNIQUE (conversation, provider_id, kind),
  FOREIGN KEY (provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id)
);
CREATE INDEX voice_ai_usage_period ON voice_ai_usage(workspace_id, period);

-- Knowledge: vectors for meaning-based search, earlier versions and a review date.
ALTER TABLE voice_knowledge_chunks ADD COLUMN embedding real[];
ALTER TABLE voice_knowledge_chunks ADD COLUMN embedding_model text;
ALTER TABLE voice_knowledge_documents ADD COLUMN review_at bigint;
CREATE TABLE voice_knowledge_versions (
  document_id text NOT NULL,
  rev integer NOT NULL,
  workspace_id text NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  replaced_by text NOT NULL,
  replaced_at bigint NOT NULL,
  PRIMARY KEY (document_id, rev),
  FOREIGN KEY (document_id, workspace_id) REFERENCES voice_knowledge_documents(id, workspace_id) ON DELETE CASCADE
);

-- A translation is kept beside the original transcript and never replaces it.
ALTER TABLE voice_transcripts ADD COLUMN translation jsonb;
