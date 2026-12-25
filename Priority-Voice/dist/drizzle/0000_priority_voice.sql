CREATE TABLE workspaces (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL, payload TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX workspaces_owner ON workspaces(owner_id);
--> statement-breakpoint
CREATE TABLE recordings (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), contact_id TEXT NOT NULL,
 object_key TEXT NOT NULL, filename TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL,
 consent_note TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX recordings_workspace ON recordings(workspace_id);
--> statement-breakpoint
CREATE TABLE audit (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), actor TEXT NOT NULL,
 action TEXT NOT NULL, created_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX audit_workspace ON audit(workspace_id, created_at);
--> statement-breakpoint
CREATE TABLE provider_tests (
 id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), created_at TEXT NOT NULL,
 status TEXT NOT NULL, provider_sid TEXT
);
