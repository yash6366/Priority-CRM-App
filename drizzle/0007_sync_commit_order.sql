-- Keep sync journal sequence allocation in commit order. The transaction-scoped
-- lock is held until the record mutation and its trigger have committed, so a
-- later journal sequence cannot become visible before an earlier one.
CREATE OR REPLACE FUNCTION priority_sync_records_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(1347568468, 2);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS priority_sync_records_lock_trigger ON records;
CREATE TRIGGER priority_sync_records_lock_trigger BEFORE INSERT OR UPDATE OR DELETE ON records FOR EACH STATEMENT EXECUTE FUNCTION priority_sync_records_lock();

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
