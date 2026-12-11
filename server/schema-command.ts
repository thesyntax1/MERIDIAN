export const commandMigration = `
CREATE TABLE meridian.command_events (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  task_key text NOT NULL CHECK (length(task_key) BETWEEN 5 AND 180),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 100),
  account_id uuid NOT NULL,
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[0-9a-f]{64}$'),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('open', 'snoozed', 'done', 'dismissed')),
  snooze_until date,
  note text NOT NULL CHECK (length(note) BETWEEN 4 AND 320),
  snapshot jsonb NOT NULL CHECK ((jsonb_typeof(snapshot) = 'object' AND snapshot->>'key' = task_key) IS TRUE),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'snoozed') = (snooze_until IS NOT NULL)),
  PRIMARY KEY (workspace_id, task_key, revision),
  UNIQUE (workspace_id, request_id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id)
);
`;
