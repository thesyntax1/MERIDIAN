// The plan and its verified baseline are immutable. All subsequent decisions are appended below.
export const trialsMigration = `
CREATE TABLE meridian.decision_trials (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  id uuid NOT NULL,
  ledger_version integer NOT NULL,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, id),
  FOREIGN KEY (workspace_id, ledger_version) REFERENCES meridian.ledger_imports (workspace_id, version)
);
CREATE INDEX decision_trials_workspace_date ON meridian.decision_trials (workspace_id, created_at DESC);
CREATE TABLE meridian.decision_trial_events (
  workspace_id uuid NOT NULL,
  trial_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 40),
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[0-9a-f]{64}$'),
  account_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create', 'start', 'note', 'measure', 'cancel')),
  status text NOT NULL CHECK (status IN ('draft', 'tracking', 'measured', 'cancelled')),
  note text NOT NULL CHECK (length(note) BETWEEN 4 AND 600),
  measurement jsonb,
  measured_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, trial_id, revision),
  UNIQUE (workspace_id, request_id),
  FOREIGN KEY (workspace_id, trial_id) REFERENCES meridian.decision_trials (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, measured_version) REFERENCES meridian.ledger_imports (workspace_id, version),
  CHECK ((revision = 1) = (action = 'create')),
  CHECK ((action = 'create' AND status = 'draft') OR (action = 'start' AND status = 'tracking') OR (action = 'note' AND status IN ('draft', 'tracking'))
    OR (action = 'measure' AND status = 'measured') OR (action = 'cancel' AND status = 'cancelled')),
  CHECK ((action = 'measure' AND measurement IS NOT NULL AND jsonb_typeof(measurement) = 'object' AND measured_version IS NOT NULL)
    OR (action <> 'measure' AND measurement IS NULL AND measured_version IS NULL))
);
`;
