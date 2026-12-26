-- Automatic calling. Additive: no existing row is changed or removed.

-- What put a call in the queue, how long to wait between tries, and when a first try would come too late to be useful.
ALTER TABLE voice_call_queue ADD COLUMN trigger text NOT NULL DEFAULT 'manual'
  CHECK (trigger IN ('manual','campaign','new_lead','meta_lead','website','follow_up','appointment_callback','missed_call'));
ALTER TABLE voice_call_queue ADD COLUMN source_ref text NOT NULL DEFAULT '';
ALTER TABLE voice_call_queue ADD COLUMN gap_minutes integer CHECK (gap_minutes BETWEEN 5 AND 10080);
ALTER TABLE voice_call_queue ADD COLUMN expires_at bigint;
CREATE INDEX voice_call_queue_trigger ON voice_call_queue(workspace_id, trigger, created_at DESC);

-- Where a source's leads come from. Meta sources are read from Meta with the owner's own access token.
ALTER TABLE voice_lead_sources ADD COLUMN kind text NOT NULL DEFAULT 'website' CHECK (kind IN ('website','meta','other'));
ALTER TABLE voice_lead_sources ADD COLUMN config jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE INDEX voice_lead_receipts_lead ON voice_lead_receipts(lead_id, at DESC);
