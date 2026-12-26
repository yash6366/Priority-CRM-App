-- Evidence for what the AI records about a customer. Additive: no existing row is changed or removed.
-- status: confirmed (plainly said), approximate, inferred (an AI suggestion that is never written to the lead),
-- verified (checked by a person). A detail nobody knows has no row.
CREATE TABLE voice_facts (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  conversation text NOT NULL,
  lead_id text,
  field text NOT NULL CHECK (field IN ('service','city','company','email','budget','timeline','notes')),
  value text NOT NULL,
  status text NOT NULL CHECK (status IN ('confirmed','approximate','inferred','verified')),
  suggested boolean NOT NULL DEFAULT false,
  turn integer,
  excerpt text NOT NULL DEFAULT '',
  source text NOT NULL,
  reason text NOT NULL DEFAULT '',
  previous jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by text,
  reviewed_at bigint,
  rejected boolean NOT NULL DEFAULT false,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (conversation, field, suggested),
  -- A fact without the customer's words behind it cannot be stored as one.
  CHECK (suggested OR (turn IS NOT NULL AND turn > 0 AND excerpt <> '')),
  CHECK (NOT suggested OR status = 'inferred' OR (status = 'verified' AND reviewed_by IS NOT NULL)),
  CHECK (suggested OR status <> 'inferred')
);
CREATE INDEX voice_facts_lead ON voice_facts(lead_id, field, updated_at DESC);
CREATE INDEX voice_facts_ws ON voice_facts(workspace_id, updated_at DESC);
CREATE TRIGGER voice_facts_ws_check BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_facts FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();
