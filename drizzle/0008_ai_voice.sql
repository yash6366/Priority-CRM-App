-- AI Voice module. Additive only: no existing table is altered or emptied.
-- Conventions: *_at columns are epoch milliseconds, *_minor columns are paise.
-- Composite foreign keys (id, workspace_id) make cross-workspace references impossible.

CREATE TABLE voice_workspaces (
  id text PRIMARY KEY,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  rev integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
INSERT INTO voice_workspaces(id,name,created_at,updated_at)
VALUES('main','Main workspace',(extract(epoch FROM clock_timestamp())*1000)::bigint,(extract(epoch FROM clock_timestamp())*1000)::bigint);

-- Installation-wide switch per provider type, controlled by the Super Admin only.
CREATE TABLE voice_provider_policies (
  type text PRIMARY KEY,
  enabled boolean NOT NULL,
  updated_by text NOT NULL,
  updated_at bigint NOT NULL
);

CREATE TABLE voice_providers (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  kind text NOT NULL CHECK (kind IN ('telephony','stt','llm','tts')),
  type text NOT NULL,
  name text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  approved_at bigint,
  approved_by text,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  secret text,
  hook_hash text,
  max_concurrent integer NOT NULL DEFAULT 1 CHECK (max_concurrent BETWEEN 1 AND 100),
  spend_limit_minor bigint NOT NULL DEFAULT 0 CHECK (spend_limit_minor >= 0),
  cost_per_minute_minor bigint NOT NULL DEFAULT 0 CHECK (cost_per_minute_minor >= 0),
  on_disable_pending text NOT NULL DEFAULT 'suspend' CHECK (on_disable_pending IN ('suspend','reroute')),
  on_disable_active text NOT NULL DEFAULT 'finish' CHECK (on_disable_active IN ('finish','terminate')),
  health text NOT NULL DEFAULT 'untested' CHECK (health IN ('untested','ok','failing')),
  health_note text NOT NULL DEFAULT '',
  health_at bigint,
  failures integer NOT NULL DEFAULT 0,
  rev integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id)
);
CREATE UNIQUE INDEX voice_providers_name ON voice_providers(workspace_id, kind, lower(name));
CREATE UNIQUE INDEX voice_providers_hook ON voice_providers(hook_hash) WHERE hook_hash IS NOT NULL;

CREATE TABLE voice_agents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  name text NOT NULL,
  purpose text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  published_version integer,
  latest_version integer NOT NULL DEFAULT 1,
  rev integer NOT NULL DEFAULT 1,
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id)
);
CREATE UNIQUE INDEX voice_agents_name ON voice_agents(workspace_id, lower(name)) WHERE status <> 'archived';

CREATE TABLE voice_agent_versions (
  agent_id text NOT NULL,
  version integer NOT NULL,
  workspace_id text NOT NULL,
  config jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('draft','published','superseded')),
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  published_at bigint,
  PRIMARY KEY (agent_id, version),
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id) ON DELETE CASCADE
);

CREATE TABLE voice_knowledge_documents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  title text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('text','faq','pdf','docx','website','catalogue','service','policy','script','pricing')),
  source text NOT NULL DEFAULT '',
  content text NOT NULL,
  rev integer NOT NULL DEFAULT 1,
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id)
);
CREATE INDEX voice_knowledge_documents_ws ON voice_knowledge_documents(workspace_id, updated_at DESC);
CREATE TABLE voice_knowledge_chunks (
  document_id text NOT NULL,
  position integer NOT NULL,
  workspace_id text NOT NULL,
  body text NOT NULL,
  PRIMARY KEY (document_id, position),
  FOREIGN KEY (document_id, workspace_id) REFERENCES voice_knowledge_documents(id, workspace_id) ON DELETE CASCADE
);
CREATE TABLE voice_agent_knowledge (
  agent_id text NOT NULL,
  document_id text NOT NULL,
  workspace_id text NOT NULL,
  PRIMARY KEY (agent_id, document_id),
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (document_id, workspace_id) REFERENCES voice_knowledge_documents(id, workspace_id) ON DELETE CASCADE
);

CREATE TABLE voice_phone_numbers (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  provider_id text NOT NULL,
  number text NOT NULL,
  label text NOT NULL DEFAULT '',
  authorised boolean NOT NULL DEFAULT false,
  authorisation_note text NOT NULL DEFAULT '',
  outbound boolean NOT NULL DEFAULT false,
  inbound boolean NOT NULL DEFAULT false,
  inbound_agent_id text,
  rev integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  UNIQUE (provider_id, number),
  FOREIGN KEY (provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (inbound_agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id)
);

-- Per-agent runtime selection. Empty values fall back to the workspace defaults.
CREATE TABLE voice_agent_settings (
  agent_id text PRIMARY KEY,
  workspace_id text NOT NULL,
  telephony_provider_id text,
  number_id text,
  stt_provider_id text,
  llm_provider_id text,
  tts_provider_id text,
  updated_at bigint NOT NULL,
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (telephony_provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (stt_provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (llm_provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (tts_provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (number_id, workspace_id) REFERENCES voice_phone_numbers(id, workspace_id)
);

CREATE TABLE voice_campaigns (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  name text NOT NULL,
  agent_id text NOT NULL,
  mode text NOT NULL DEFAULT 'simulation' CHECK (mode IN ('simulation','live')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','cancelled','completed')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_id text,
  number_id text,
  spend_limit_minor bigint NOT NULL DEFAULT 0 CHECK (spend_limit_minor >= 0),
  sim_clock_at bigint,
  stop_reason text NOT NULL DEFAULT '',
  rev integer NOT NULL DEFAULT 1,
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id),
  FOREIGN KEY (provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (number_id, workspace_id) REFERENCES voice_phone_numbers(id, workspace_id)
);
CREATE UNIQUE INDEX voice_campaigns_name ON voice_campaigns(workspace_id, lower(name));

CREATE TABLE voice_campaign_leads (
  campaign_id text NOT NULL,
  lead_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  workspace_id text NOT NULL,
  state text NOT NULL DEFAULT 'queued',
  attempts integer NOT NULL DEFAULT 0,
  outcome text NOT NULL DEFAULT '',
  persona text NOT NULL DEFAULT '',
  added_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  PRIMARY KEY (campaign_id, lead_id),
  FOREIGN KEY (campaign_id, workspace_id) REFERENCES voice_campaigns(id, workspace_id) ON DELETE CASCADE
);

CREATE TABLE voice_call_queue (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  campaign_id text,
  lead_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  agent_id text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('simulation','live')),
  phone text NOT NULL,
  idempotency_key text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','leased','dialing','suspended','done','cancelled','failed','check')),
  run_at bigint NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 1 CHECK (max_attempts BETWEEN 1 AND 6),
  requeues integer NOT NULL DEFAULT 0,
  provider_id text,
  lease_token text,
  lease_until_at bigint,
  reason text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  UNIQUE (workspace_id, idempotency_key),
  FOREIGN KEY (campaign_id, workspace_id) REFERENCES voice_campaigns(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id),
  FOREIGN KEY (provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id)
);
CREATE INDEX voice_call_queue_due ON voice_call_queue(state, run_at);
-- One outstanding call per phone number, workspace and mode, whatever campaign it came from.
CREATE UNIQUE INDEX voice_call_queue_active ON voice_call_queue(workspace_id, mode, phone)
  WHERE state IN ('queued','leased','dialing','suspended','check');

CREATE TABLE voice_consents (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  lead_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  phone text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('call','recording')),
  status text NOT NULL CHECK (status IN ('granted','withdrawn')),
  source text NOT NULL,
  evidence text NOT NULL CHECK (length(trim(evidence)) > 0),
  recorded_by text NOT NULL,
  recorded_at bigint NOT NULL,
  expires_at bigint,
  UNIQUE (id, workspace_id)
);
CREATE INDEX voice_consents_lead ON voice_consents(workspace_id, lead_id, kind, recorded_at DESC);

CREATE TABLE voice_suppression_list (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  phone text NOT NULL,
  reason text NOT NULL,
  source text NOT NULL,
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  UNIQUE (workspace_id, phone)
);

CREATE TABLE voice_calls (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  queue_id text,
  attempt integer NOT NULL DEFAULT 1,
  campaign_id text,
  lead_id text REFERENCES records(id) ON DELETE SET NULL,
  agent_id text,
  agent_version integer,
  mode text NOT NULL CHECK (mode IN ('simulation','live')),
  direction text NOT NULL CHECK (direction IN ('inbound','outbound')),
  provider_id text,
  provider_type text NOT NULL,
  provider_call_id text,
  phone text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('placing','ringing','in_progress','completed','no_answer','busy','failed','cancelled','unknown')),
  outcome text NOT NULL DEFAULT '',
  language text NOT NULL DEFAULT '',
  consent_id text,
  recording_consent_id text,
  media_hash text,
  would_call_at bigint,
  started_at bigint NOT NULL,
  answered_at bigint,
  ended_at bigint,
  seconds integer NOT NULL DEFAULT 0,
  cost_minor bigint NOT NULL DEFAULT 0,
  reserved_minor bigint NOT NULL DEFAULT 0,
  handoff_status text NOT NULL DEFAULT '' CHECK (handoff_status IN ('','requested','accepted','transferred','closed')),
  handoff_to text,
  proposed jsonb NOT NULL DEFAULT '{}'::jsonb,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  UNIQUE (queue_id, attempt),
  UNIQUE (provider_id, provider_call_id),
  -- Simulated and real calls cannot be mixed up: only the simulator creates simulated calls.
  CHECK ((mode = 'simulation') = (provider_type = 'simulation')),
  FOREIGN KEY (queue_id, workspace_id) REFERENCES voice_call_queue(id, workspace_id),
  FOREIGN KEY (campaign_id, workspace_id) REFERENCES voice_campaigns(id, workspace_id),
  FOREIGN KEY (agent_id, workspace_id) REFERENCES voice_agents(id, workspace_id),
  FOREIGN KEY (provider_id, workspace_id) REFERENCES voice_providers(id, workspace_id),
  FOREIGN KEY (consent_id, workspace_id) REFERENCES voice_consents(id, workspace_id),
  FOREIGN KEY (recording_consent_id, workspace_id) REFERENCES voice_consents(id, workspace_id)
);
CREATE INDEX voice_calls_ws ON voice_calls(workspace_id, started_at DESC);
CREATE INDEX voice_calls_lead ON voice_calls(lead_id, started_at DESC);
CREATE INDEX voice_calls_active ON voice_calls(workspace_id, status) WHERE status IN ('placing','ringing','in_progress','unknown');

CREATE TABLE voice_call_events (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  call_id text NOT NULL,
  type text NOT NULL,
  event_key text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at bigint NOT NULL,
  UNIQUE (call_id, event_key),
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX voice_call_events_call ON voice_call_events(call_id, at);

CREATE TABLE voice_recordings (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  call_id text NOT NULL,
  consent_id text NOT NULL,
  object_key text NOT NULL,
  mime text NOT NULL,
  ext text NOT NULL,
  bytes integer NOT NULL,
  source text NOT NULL CHECK (source IN ('upload','provider')),
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  expires_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  UNIQUE (call_id),
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (consent_id, workspace_id) REFERENCES voice_consents(id, workspace_id)
);
CREATE INDEX voice_recordings_expiry ON voice_recordings(expires_at);

CREATE TABLE voice_transcripts (
  call_id text PRIMARY KEY,
  workspace_id text NOT NULL,
  turns jsonb NOT NULL,
  language text NOT NULL DEFAULT '',
  source text NOT NULL,
  expires_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id) ON DELETE CASCADE
);
CREATE TABLE voice_summaries (
  call_id text PRIMARY KEY,
  workspace_id text NOT NULL,
  summary jsonb NOT NULL,
  generated_by text NOT NULL,
  reviewed_by text,
  reviewed_at bigint,
  updated_at bigint NOT NULL,
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id) ON DELETE CASCADE
);

CREATE TABLE voice_appointments (
  id text PRIMARY KEY,
  workspace_id text NOT NULL,
  call_id text,
  lead_id text REFERENCES records(id) ON DELETE CASCADE,
  task_id text,
  mode text NOT NULL CHECK (mode IN ('simulation','live')),
  starts_at bigint NOT NULL,
  minutes integer NOT NULL DEFAULT 30,
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','declined','cancelled')),
  decided_by text,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX voice_appointments_slot ON voice_appointments(workspace_id, mode, starts_at) WHERE status = 'confirmed';

CREATE TABLE voice_usage (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  call_id text NOT NULL,
  campaign_id text,
  provider_id text,
  mode text NOT NULL CHECK (mode IN ('simulation','live')),
  period text NOT NULL,
  seconds integer NOT NULL,
  cost_minor bigint NOT NULL,
  cost_source text NOT NULL CHECK (cost_source IN ('estimate','provider','none')),
  at bigint NOT NULL,
  UNIQUE (call_id),
  FOREIGN KEY (call_id, workspace_id) REFERENCES voice_calls(id, workspace_id)
);
CREATE INDEX voice_usage_period ON voice_usage(workspace_id, period, mode);

-- Manual invoice ledger. No payment gateway is connected.
CREATE TABLE voice_billing (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  number text NOT NULL,
  description text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  paid_minor bigint NOT NULL DEFAULT 0 CHECK (paid_minor >= 0 AND paid_minor <= amount_minor),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid','void')),
  period text NOT NULL DEFAULT '',
  due_at bigint,
  payments jsonb NOT NULL DEFAULT '[]'::jsonb,
  rev integer NOT NULL DEFAULT 1,
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (id, workspace_id),
  UNIQUE (workspace_id, number)
);

-- Authorised inbound lead sources (website forms, ad lead relays).
CREATE TABLE voice_lead_sources (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  name text NOT NULL,
  secret text NOT NULL,
  hook_hash text NOT NULL UNIQUE,
  enabled boolean NOT NULL DEFAULT true,
  owner text NOT NULL DEFAULT 'me',
  service text NOT NULL,
  received integer NOT NULL DEFAULT 0,
  last_at bigint,
  created_at bigint NOT NULL,
  UNIQUE (id, workspace_id)
);
CREATE TABLE voice_lead_receipts (
  source_id text NOT NULL,
  external_id text NOT NULL,
  lead_id text,
  at bigint NOT NULL,
  PRIMARY KEY (source_id, external_id),
  FOREIGN KEY (source_id) REFERENCES voice_lead_sources(id) ON DELETE CASCADE
);

CREATE TABLE voice_audit_logs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  actor text NOT NULL,
  action text NOT NULL,
  target text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  at bigint NOT NULL
);
CREATE INDEX voice_audit_logs_ws ON voice_audit_logs(workspace_id, at DESC);

-- A lead referenced by voice rows must belong to the same workspace.
CREATE FUNCTION voice_check_lead_workspace() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lead_workspace text;
BEGIN
  IF NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  SELECT coalesce(data::jsonb->>'workspace','main') INTO lead_workspace FROM records WHERE id=NEW.lead_id AND kind='lead';
  IF lead_workspace IS DISTINCT FROM NEW.workspace_id THEN
    RAISE EXCEPTION 'Lead belongs to another workspace' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER voice_campaign_leads_ws BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_campaign_leads FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();
CREATE TRIGGER voice_call_queue_ws BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_call_queue FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();
CREATE TRIGGER voice_calls_ws BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_calls FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();
CREATE TRIGGER voice_consents_ws BEFORE INSERT OR UPDATE OF lead_id, workspace_id ON voice_consents FOR EACH ROW EXECUTE FUNCTION voice_check_lead_workspace();

-- Whichever part of the CRM opts a customer out or archives them, waiting calls stop in the same transaction.
CREATE FUNCTION voice_stop_for_lead() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb; stamp bigint;
BEGIN
  IF NEW.kind <> 'lead' THEN RETURN NEW; END IF;
  d := NEW.data::jsonb;
  IF coalesce(d->>'permission','') <> 'Opted out' AND coalesce(d->>'archived','false') <> 'true' THEN RETURN NEW; END IF;
  stamp := NEW.updated;
  UPDATE voice_call_queue SET state='cancelled', updated_at=stamp, lease_token=NULL,
    reason=CASE WHEN d->>'permission'='Opted out' THEN 'Customer opted out' ELSE 'Lead archived' END
    WHERE lead_id=NEW.id AND state IN ('queued','leased','suspended');
  UPDATE voice_campaign_leads SET state='cancelled', updated_at=stamp WHERE lead_id=NEW.id AND state IN ('queued','retry');
  RETURN NEW;
END;
$$;
CREATE TRIGGER voice_stop_for_lead_trigger AFTER INSERT OR UPDATE ON records FOR EACH ROW EXECUTE FUNCTION voice_stop_for_lead();

-- Deletions must reach only the workspace the record belonged to.
CREATE OR REPLACE FUNCTION priority_sync_records_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(NEW.id,NEW.kind,NULL,false,NEW.updated);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(
      NEW.id,NEW.kind,
      jsonb_strip_nulls(jsonb_build_object('owner',OLD.data::jsonb->'owner','lead',OLD.data::jsonb->'lead','author',OLD.data::jsonb->'author','loggedBy',OLD.data::jsonb->'loggedBy','recipient',OLD.data::jsonb->'recipient','workspace',OLD.data::jsonb->'workspace')),
      false,NEW.updated
    );
    RETURN NEW;
  ELSE
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(
      OLD.id,OLD.kind,
      jsonb_strip_nulls(jsonb_build_object('owner',OLD.data::jsonb->'owner','lead',OLD.data::jsonb->'lead','author',OLD.data::jsonb->'author','loggedBy',OLD.data::jsonb->'loggedBy','recipient',OLD.data::jsonb->'recipient','workspace',OLD.data::jsonb->'workspace')),
      true,(extract(epoch FROM clock_timestamp())*1000)::bigint
    );
    RETURN OLD;
  END IF;
END;
$$;
