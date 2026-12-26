-- Businesses. The voice workspace becomes the business of the whole CRM. Additive: no row is deleted and every id stays.
-- Existing records belong to the first business, or to the workspace they already name.

UPDATE voice_workspaces SET name='Priority Ads Agency' WHERE id='main' AND name='Main workspace';
CREATE VIEW businesses AS SELECT id,name,status,settings,rev,created_at,updated_at FROM voice_workspaces;

-- Every record belongs to one business. The database works it out and refuses a record that crosses two.
ALTER TABLE records ADD COLUMN business_id text;
UPDATE records SET business_id=coalesce(nullif(data::jsonb->>'workspace',''),'main') WHERE kind IN ('lead','member');
UPDATE records r SET business_id=coalesce(
  (SELECT l.business_id FROM records l WHERE l.kind='lead' AND l.id=r.data::jsonb->>'lead'),
  nullif(r.data::jsonb->>'workspace',''),
  (SELECT m.business_id FROM records m WHERE m.kind='member' AND m.id=coalesce(r.data::jsonb->>'recipient',r.data::jsonb->>'owner')),
  (SELECT l.business_id FROM records l WHERE l.kind='lead' AND r.kind='notification' AND l.id=r.data::jsonb->>'linkId'),
  'main') WHERE r.business_id IS NULL;
-- A workspace name that no longer exists would break the link below. Such records return to the first business.
UPDATE records SET business_id='main' WHERE business_id NOT IN (SELECT id FROM voice_workspaces);
ALTER TABLE records ALTER COLUMN business_id SET NOT NULL;
ALTER TABLE records ADD CONSTRAINT records_business FOREIGN KEY (business_id) REFERENCES voice_workspaces(id);
CREATE INDEX records_business_kind ON records(business_id, kind, updated DESC);
CREATE INDEX records_lead_ref ON records((data::jsonb->>'lead')) WHERE kind IN ('task','note','call','msg','workitem');
CREATE INDEX records_lead_phone ON records(business_id, (data::jsonb->>'normalized')) WHERE kind='lead';

CREATE FUNCTION records_business_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb; named text; other text; person text;
BEGIN
  d := NEW.data::jsonb;
  named := nullif(d->>'workspace','');
  IF TG_OP='UPDATE' THEN
    -- A record never moves to another business.
    IF named IS NOT NULL AND named<>OLD.business_id THEN RAISE EXCEPTION 'A record cannot move to another business' USING ERRCODE='23514'; END IF;
    named := OLD.business_id;
  END IF;
  IF NEW.kind<>'lead' AND nullif(d->>'lead','') IS NOT NULL THEN
    SELECT business_id INTO other FROM records WHERE id=d->>'lead' AND kind='lead';
    IF other IS NOT NULL THEN
      IF named IS NOT NULL AND named<>other THEN RAISE EXCEPTION 'Customer belongs to another business' USING ERRCODE='23514'; END IF;
      named := other;
    END IF;
  END IF;
  person := nullif(CASE WHEN NEW.kind='notification' THEN d->>'recipient' ELSE d->>'owner' END,'');
  IF person IS NOT NULL AND person<>'me' AND NEW.kind IN ('lead','task','workitem','notification') THEN
    SELECT business_id INTO other FROM records WHERE id=person AND kind='member';
    IF FOUND THEN
      IF named IS NULL AND NEW.kind<>'lead' THEN named := other; END IF;
      IF other<>coalesce(named,'main') AND (TG_OP='INSERT' OR person IS DISTINCT FROM (OLD.data::jsonb->>'owner')) THEN
        RAISE EXCEPTION 'Employee belongs to another business' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  IF named IS NULL AND NEW.kind='notification' AND nullif(d->>'linkId','') IS NOT NULL THEN
    SELECT business_id INTO named FROM records WHERE id=d->>'linkId';
  END IF;
  NEW.business_id := coalesce(named,'main');
  RETURN NEW;
END;
$$;
CREATE TRIGGER records_business_check_trigger BEFORE INSERT OR UPDATE ON records FOR EACH ROW EXECUTE FUNCTION records_business_check();

-- One membership per person and business. The same person may join several businesses.
-- Installations that already hold a duplicate start normally; the server still refuses new ones.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM records WHERE kind='member' AND coalesce(data::jsonb->>'email','')<>'' GROUP BY business_id,lower(data::jsonb->>'email') HAVING count(*)>1) THEN
    CREATE UNIQUE INDEX records_member_email ON records(business_id, lower(data::jsonb->>'email')) WHERE kind='member' AND coalesce(data::jsonb->>'email','')<>'';
  END IF;
END;
$$;

-- Linked accounts, imports, rules and history belong to a business too.
ALTER TABLE channels ADD COLUMN business_id text NOT NULL DEFAULT 'main' REFERENCES voice_workspaces(id);
ALTER TABLE channels DROP CONSTRAINT channels_pkey;
ALTER TABLE channels ADD PRIMARY KEY (business_id, name);
-- One social account reports to one business, so an incoming message can never be ambiguous.
CREATE UNIQUE INDEX channels_account ON channels(name, account);
ALTER TABLE actions ADD COLUMN business_id text NOT NULL DEFAULT 'main';
CREATE INDEX actions_business ON actions(business_id, at DESC);
ALTER TABLE import_jobs ADD COLUMN business_id text NOT NULL DEFAULT 'main';
ALTER TABLE automation_runs ADD COLUMN business_id text NOT NULL DEFAULT 'main';

-- Live updates and phone sync need the business of a record that was removed or changed.
CREATE OR REPLACE FUNCTION priority_sync_records_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d jsonb;
BEGIN
  IF TG_OP='INSERT' THEN
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(NEW.id,NEW.kind,NULL,false,NEW.updated);
    RETURN NEW;
  END IF;
  d := OLD.data::jsonb;
  INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(OLD.id,OLD.kind,
    jsonb_strip_nulls(jsonb_build_object('owner',d->'owner','lead',d->'lead','author',d->'author','loggedBy',d->'loggedBy','recipient',d->'recipient','workspace',OLD.business_id)),
    TG_OP='DELETE',CASE WHEN TG_OP='DELETE' THEN (extract(epoch FROM clock_timestamp())*1000)::bigint ELSE NEW.updated END);
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END;
$$;
