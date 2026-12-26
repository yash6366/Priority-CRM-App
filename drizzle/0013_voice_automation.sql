-- Appointment reminders, and a sign of life from the program that places the calls. Additive.
ALTER TABLE voice_call_queue DROP CONSTRAINT voice_call_queue_trigger_check;
ALTER TABLE voice_call_queue ADD CONSTRAINT voice_call_queue_trigger_check
  CHECK (trigger IN ('manual','campaign','new_lead','meta_lead','website','follow_up','appointment_callback','appointment_reminder','missed_call'));

-- What the customer answered when they were reminded. The appointment itself is only ever changed by a person.
ALTER TABLE voice_appointments ADD COLUMN reminder text NOT NULL DEFAULT '' CHECK (reminder IN ('','coming','change','unclear','no_answer'));
ALTER TABLE voice_appointments ADD COLUMN reminded_at bigint;
ALTER TABLE voice_appointments ADD COLUMN decided_at bigint;
UPDATE voice_appointments SET decided_at=updated_at WHERE status='confirmed';

-- One row per running server. A row that is no longer renewed means that nothing starts calls.
CREATE TABLE voice_workers (
  id text PRIMARY KEY,
  live boolean NOT NULL, -- can hold a telephone conversation
  started_at bigint NOT NULL,
  seen_at bigint NOT NULL,
  runs integer NOT NULL DEFAULT 0,
  error text NOT NULL DEFAULT '',
  error_at bigint
);
