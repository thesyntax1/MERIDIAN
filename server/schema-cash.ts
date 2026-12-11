export const cashMigration = `
CREATE UNIQUE INDEX meridian_stock_plan_tenant_id ON meridian.stock_plans (workspace_id, id);

CREATE TABLE meridian.cash_calendars (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  account_id uuid NOT NULL,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL,
  ledger_version integer,
  stock_plan_id uuid,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  canonical_sha256 text NOT NULL CHECK (canonical_sha256 ~ '^[0-9a-f]{64}$'),
  report jsonb NOT NULL CHECK (jsonb_typeof(report) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, canonical_sha256),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, ledger_version) REFERENCES meridian.ledger_imports (workspace_id, version),
  FOREIGN KEY (workspace_id, stock_plan_id) REFERENCES meridian.stock_plans (workspace_id, id)
);
CREATE INDEX meridian_cash_calendar_history ON meridian.cash_calendars (workspace_id, sequence DESC);

CREATE TABLE meridian.cash_focus (
  workspace_id uuid PRIMARY KEY REFERENCES meridian.workspaces(id),
  account_id uuid NOT NULL,
  calendar_id uuid,
  revision integer NOT NULL CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, calendar_id) REFERENCES meridian.cash_calendars (workspace_id, id)
);
`;
