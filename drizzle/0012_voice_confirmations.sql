-- The customer's own "yes" to a read-back, and two details that are only ever shown to staff. Additive.
ALTER TABLE voice_facts ADD COLUMN agreed_turn integer CHECK (agreed_turn > 0);
ALTER TABLE voice_facts DROP CONSTRAINT voice_facts_field_check;
ALTER TABLE voice_facts ADD CONSTRAINT voice_facts_field_check CHECK (field IN ('service','city','company','email','budget','timeline','notes','name','phone'));

-- Tests by people: what they really said beside what was heard, and their marks. Also the checks of a first telephone call.
CREATE TABLE voice_tests (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES voice_workspaces(id),
  conversation text NOT NULL UNIQUE,
  way text NOT NULL CHECK (way IN ('microphone','telephone')),
  speaker text NOT NULL CHECK (speaker IN ('human','simulated')),
  native boolean NOT NULL DEFAULT false,
  tester text NOT NULL,
  region text NOT NULL DEFAULT '',
  scenario text NOT NULL,
  language text NOT NULL,
  words integer NOT NULL DEFAULT 0, -- words really said, in the checked lines
  word_errors integer NOT NULL DEFAULT 0,
  letters integer NOT NULL DEFAULT 0,
  letter_errors integer NOT NULL DEFAULT 0,
  unheard integer NOT NULL DEFAULT 0, -- sentences that never appeared
  fields jsonb NOT NULL DEFAULT '{}'::jsonb, -- detail -> right, wrong or missing
  invented boolean NOT NULL DEFAULT false,
  ratings jsonb NOT NULL DEFAULT '{}'::jsonb,
  checks jsonb NOT NULL DEFAULT '{}'::jsonb,
  reply_ms integer NOT NULL DEFAULT 0,
  lines jsonb NOT NULL DEFAULT '[]'::jsonb, -- emptied when the conversation itself is deleted
  setup jsonb NOT NULL DEFAULT '{}'::jsonb,
  note text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at bigint NOT NULL,
  updated_at bigint NOT NULL,
  CHECK (speaker = 'human' OR NOT native)
);
CREATE INDEX voice_tests_ws ON voice_tests(workspace_id, created_at DESC);
