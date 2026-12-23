CREATE TABLE sync_changes (
  seq bigserial PRIMARY KEY,
  record_id text NOT NULL,
  kind text NOT NULL,
  before_scope jsonb,
  deleted boolean NOT NULL DEFAULT false,
  changed bigint NOT NULL
);
CREATE INDEX sync_changes_time ON sync_changes(changed);
CREATE TABLE sync_metadata (id text PRIMARY KEY, value text NOT NULL);
CREATE OR REPLACE FUNCTION priority_sync_records_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(NEW.id,NEW.kind,NULL,false,NEW.updated);
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(
      NEW.id,NEW.kind,
      jsonb_strip_nulls(jsonb_build_object('owner',OLD.data::jsonb->'owner','lead',OLD.data::jsonb->'lead','author',OLD.data::jsonb->'author','loggedBy',OLD.data::jsonb->'loggedBy','recipient',OLD.data::jsonb->'recipient')),
      false,NEW.updated
    );
    RETURN NEW;
  ELSE
    INSERT INTO sync_changes(record_id,kind,before_scope,deleted,changed) VALUES(
      OLD.id,OLD.kind,
      jsonb_strip_nulls(jsonb_build_object('owner',OLD.data::jsonb->'owner','lead',OLD.data::jsonb->'lead','author',OLD.data::jsonb->'author','loggedBy',OLD.data::jsonb->'loggedBy','recipient',OLD.data::jsonb->'recipient')),
      true,(extract(epoch FROM clock_timestamp())*1000)::bigint
    );
    RETURN OLD;
  END IF;
END;
$$;
CREATE TRIGGER priority_sync_records_change_trigger AFTER INSERT OR UPDATE OR DELETE ON records FOR EACH ROW EXECUTE FUNCTION priority_sync_records_change();
