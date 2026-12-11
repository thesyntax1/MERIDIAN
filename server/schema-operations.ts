export const operationsMigration = `
CREATE UNIQUE INDEX meridian_import_tenant_id ON meridian.imports (workspace_id, id);

CREATE TABLE meridian.stock_plans (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  account_id uuid NOT NULL,
  inventory_id uuid NOT NULL,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL,
  canonical_sha256 text NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  data_digest text NOT NULL CHECK (data_digest ~ '^[0-9a-f]{64}$'),
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array'),
  inputs jsonb NOT NULL CHECK (jsonb_typeof(inputs) = 'object'),
  report jsonb NOT NULL CHECK (jsonb_typeof(report) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, canonical_sha256),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, inventory_id) REFERENCES meridian.imports (workspace_id, id)
);
CREATE INDEX meridian_stock_plan_latest ON meridian.stock_plans (workspace_id, sequence DESC);

CREATE TABLE meridian.case_events (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  case_key text NOT NULL CHECK (length(case_key) BETWEEN 3 AND 160),
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 150),
  request_id uuid NOT NULL,
  account_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[0-9a-f]{64}$'),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  from_status text NOT NULL CHECK (from_status IN ('open', 'investigating', 'waiting', 'resolved')),
  status text NOT NULL CHECK (status IN ('open', 'investigating', 'waiting', 'resolved') AND status <> from_status),
  note text NOT NULL CHECK (length(note) BETWEEN 4 AND 500),
  finding jsonb NOT NULL CHECK (jsonb_typeof(finding) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, case_key, revision),
  UNIQUE (workspace_id, request_id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id)
);
CREATE INDEX meridian_case_latest ON meridian.case_events (workspace_id, case_key, revision DESC);
`;
