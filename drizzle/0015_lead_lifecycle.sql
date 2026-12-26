-- Lead intake history, lifecycle, handover to people and durable background work. Additive.

-- Every enquiry that arrived, also when the customer was already known. Never the reason to call somebody.
CREATE TABLE lead_enquiries (
  id text PRIMARY KEY,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  lead_id text REFERENCES records(id) ON DELETE CASCADE,
  source text NOT NULL CHECK (source IN ('manual','import','meta','whatsapp','instagram','facebook','website','call','other')),
  source_id text NOT NULL DEFAULT '', -- the verified connection, form source or import
  external_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending','created','repeat','failed')),
  detail text NOT NULL DEFAULT '',
  service text NOT NULL DEFAULT '',
  attribution jsonb NOT NULL DEFAULT '{}'::jsonb, -- campaign, ad set, ad and form as the source named them
  received_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  UNIQUE (business_id, source, source_id, external_id)
);
CREATE INDEX lead_enquiries_lead ON lead_enquiries(lead_id, received_at DESC);
CREATE INDEX lead_enquiries_time ON lead_enquiries(business_id, received_at DESC);

-- Where the AI stands with a lead. Sales stages stay in the lead itself and are never overwritten from here.
CREATE TABLE lead_lifecycle (
  lead_id text PRIMARY KEY REFERENCES records(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  ai_state text NOT NULL DEFAULT 'new' CHECK (ai_state IN ('new','eligibility','pending','assigned','scheduled','calling','completed','qualified','callback','no_answer','not_interested','invalid_number','opted_out','human_review','handed_over')),
  ai_reason text NOT NULL DEFAULT '',
  call_state text NOT NULL DEFAULT 'none' CHECK (call_state IN ('none','queued','active','ended')),
  assignment text NOT NULL DEFAULT 'unassigned' CHECK (assignment IN ('unassigned','assigned','accepted','contacted')),
  attempts integer NOT NULL DEFAULT 0,
  next_at bigint,
  since_at bigint NOT NULL,
  dirty boolean NOT NULL DEFAULT true
);
CREATE INDEX lead_lifecycle_state ON lead_lifecycle(business_id, ai_state, since_at DESC);
CREATE INDEX lead_lifecycle_dirty ON lead_lifecycle(lead_id) WHERE dirty;
CREATE TABLE lead_state_history (
  id text PRIMARY KEY,
  lead_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  from_state text NOT NULL,
  to_state text NOT NULL,
  reason text NOT NULL DEFAULT '',
  at bigint NOT NULL
);
CREATE INDEX lead_state_history_lead ON lead_state_history(lead_id, at DESC);

-- A qualified customer passed from the AI to a person. One per qualification event.
CREATE TABLE handovers (
  id text PRIMARY KEY,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  lead_id text NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  event_key text NOT NULL,
  call_id text REFERENCES voice_calls(id),
  reason text NOT NULL CHECK (reason IN ('qualified','appointment','handoff')),
  status text NOT NULL DEFAULT 'unassigned' CHECK (status IN ('unassigned','assigned','accepted','contacted','closed')),
  assigned_to text,
  assigned_by text NOT NULL DEFAULT '',
  assigned_why text NOT NULL DEFAULT '',
  task_id text,
  simulation boolean NOT NULL DEFAULT false,
  rev integer NOT NULL DEFAULT 1,
  created_at bigint NOT NULL,
  assigned_at bigint,
  accepted_at bigint,
  contacted_at bigint,
  closed_at bigint,
  updated_at bigint NOT NULL,
  UNIQUE (business_id, event_key),
  CHECK ((status='unassigned')=(assigned_to IS NULL) OR status='closed')
);
CREATE INDEX handovers_open ON handovers(business_id, status, created_at DESC);
CREATE INDEX handovers_person ON handovers(business_id, assigned_to, assigned_at DESC);
CREATE INDEX handovers_lead ON handovers(lead_id, created_at DESC);

-- Work that must not be lost. It is written together with the change that causes it.
CREATE TABLE jobs (
  id text PRIMARY KEY,
  business_id text NOT NULL REFERENCES voice_workspaces(id),
  kind text NOT NULL,
  dedupe_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','done','failed','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 50),
  run_at bigint NOT NULL,
  lease_token text,
  lease_until_at bigint,
  error text NOT NULL DEFAULT '',
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL
);
CREATE INDEX jobs_due ON jobs(run_at) WHERE state='queued';
CREATE INDEX jobs_running ON jobs(lease_until_at) WHERE state='running';
CREATE INDEX jobs_business ON jobs(business_id, state, updated_at DESC);

-- A row that names a customer must stay in the customer's business.
CREATE FUNCTION crm_check_lead_business() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE lead_business text;
BEGIN
  IF NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  SELECT business_id INTO lead_business FROM records WHERE id=NEW.lead_id AND kind='lead';
  IF lead_business IS DISTINCT FROM NEW.business_id THEN RAISE EXCEPTION 'Lead belongs to another business' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lead_enquiries_business BEFORE INSERT OR UPDATE ON lead_enquiries FOR EACH ROW EXECUTE FUNCTION crm_check_lead_business();
CREATE TRIGGER lead_lifecycle_business BEFORE INSERT OR UPDATE ON lead_lifecycle FOR EACH ROW EXECUTE FUNCTION crm_check_lead_business();
CREATE TRIGGER handovers_business BEFORE INSERT OR UPDATE ON handovers FOR EACH ROW EXECUTE FUNCTION crm_check_lead_business();
CREATE FUNCTION crm_check_handover_person() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to<>'me' AND NOT EXISTS (SELECT 1 FROM records WHERE id=NEW.assigned_to AND kind='member' AND business_id=NEW.business_id) THEN
    RAISE EXCEPTION 'Employee belongs to another business' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER handovers_person_check BEFORE INSERT OR UPDATE OF assigned_to ON handovers FOR EACH ROW EXECUTE FUNCTION crm_check_handover_person();

INSERT INTO lead_lifecycle(lead_id,business_id,since_at) SELECT id,business_id,updated FROM records WHERE kind='lead';

-- Whatever changes a lead, a waiting call, a call, a consent or a handover marks the lead. Its state is then worked out again
-- from those facts, so a state can be late after a crash but never lost or invented.
CREATE FUNCTION lead_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind<>'lead' THEN RETURN NEW; END IF;
  INSERT INTO lead_lifecycle(lead_id,business_id,since_at) VALUES(NEW.id,NEW.business_id,NEW.updated)
    ON CONFLICT (lead_id) DO UPDATE SET dirty=true WHERE NOT lead_lifecycle.dirty;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lead_changed_trigger AFTER INSERT OR UPDATE ON records FOR EACH ROW EXECUTE FUNCTION lead_changed();
CREATE FUNCTION lead_touched() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE lead_lifecycle SET dirty=true WHERE lead_id=NEW.lead_id AND NOT dirty;
  RETURN NEW;
END;
$$;
CREATE TRIGGER lead_touched_queue AFTER INSERT OR UPDATE ON voice_call_queue FOR EACH ROW EXECUTE FUNCTION lead_touched();
CREATE TRIGGER lead_touched_calls AFTER INSERT OR UPDATE ON voice_calls FOR EACH ROW EXECUTE FUNCTION lead_touched();
CREATE TRIGGER lead_touched_consent AFTER INSERT OR UPDATE ON voice_consents FOR EACH ROW EXECUTE FUNCTION lead_touched();
CREATE TRIGGER lead_touched_handover AFTER INSERT OR UPDATE ON handovers FOR EACH ROW EXECUTE FUNCTION lead_touched();
CREATE FUNCTION phone_touched() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r voice_suppression_list;
BEGIN
  r := CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
  UPDATE lead_lifecycle SET dirty=true WHERE lead_id IN (SELECT id FROM records WHERE kind='lead' AND business_id=r.workspace_id AND data::jsonb->>'normalized'=r.phone);
  RETURN r;
END;
$$;
CREATE TRIGGER phone_touched_suppression AFTER INSERT OR DELETE ON voice_suppression_list FOR EACH ROW EXECUTE FUNCTION phone_touched();
