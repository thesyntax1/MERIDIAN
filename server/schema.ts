import { commandMigration } from "./schema-command";
import { customerMigration } from "./schema-customer";
import { meetingsMigration } from "./schema-meetings";
import { reviewsMigration } from "./schema-reviews";
import { trialsMigration } from "./schema-trials";
import { purchasesMigration } from "./schema-purchases";
import { cashMigration } from "./schema-cash";
import { operationsMigration } from "./schema-operations";
import { integrationPersistenceMigration } from "./schema-integrations";
import { integrationHistoryProtectionMigration } from "./schema-integration-history";
import { integrationCredentialsMigration } from "./schema-integration-credentials";
import { integrationCredentialLifecycleMigration } from "./schema-integration-lifecycle";
import { integrationWorkspaceIsolationMigration } from "./schema-integration-rls";

// Applied in order in a transaction; never change the meaning of an already applied version.
export const initialMigration = `
CREATE SCHEMA IF NOT EXISTS meridian;

CREATE TABLE IF NOT EXISTS meridian.workspaces (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 70),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS meridian.accounts (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  email text NOT NULL UNIQUE CHECK (length(email) <= 254),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);
CREATE TABLE IF NOT EXISTS meridian.sessions (
  digest text PRIMARY KEY CHECK (length(digest) = 64),
  account_id uuid NOT NULL REFERENCES meridian.accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meridian_sessions_expiry ON meridian.sessions (expires_at);
CREATE TABLE IF NOT EXISTS meridian.auth_limits (
  digest text PRIMARY KEY,
  attempts integer NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS meridian_limits_expiry ON meridian.auth_limits (expires_at);
CREATE TABLE IF NOT EXISTS meridian.imports (
  id uuid PRIMARY KEY,
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  account_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sales', 'inventory', 'payments')),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 160),
  sha256 text NOT NULL CHECK (length(sha256) = 64),
  canonical_sha256 text NOT NULL CHECK (length(canonical_sha256) = 64),
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 4000),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, kind, canonical_sha256),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS meridian_import_history ON meridian.imports (workspace_id, sequence DESC);
CREATE INDEX IF NOT EXISTS meridian_import_active ON meridian.imports (workspace_id, kind, sequence DESC);
`;

const ledgerMigration = `
CREATE TABLE meridian.ledger_imports (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  version integer NOT NULL CHECK (version BETWEEN 1 AND 30000),
  account_id uuid NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  row_count integer NOT NULL CHECK (row_count BETWEEN 1 AND 8000),
  duplicate_count integer NOT NULL CHECK (duplicate_count >= 0 AND row_count + duplicate_count <= 8000),
  files jsonb NOT NULL CHECK (jsonb_typeof(files) = 'array' AND jsonb_array_length(files) BETWEEN 1 AND 6),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, version),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id)
);
CREATE TABLE meridian.ledger_events (
  workspace_id uuid NOT NULL,
  version integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sale', 'refund', 'charge', 'allocation', 'statement', 'transfer')),
  channel text NOT NULL CHECK (channel IN ('Trendyol', 'Hepsiburada', 'Web mağazası')),
  event_id text NOT NULL CHECK (event_id ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$'),
  payload jsonb NOT NULL CHECK (
    (jsonb_typeof(payload) = 'object' AND payload->>'kind' = kind AND payload->>'channel' = channel AND payload->>'id' = event_id) IS TRUE
  ),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 160),
  record_no integer NOT NULL CHECK (record_no BETWEEN 2 AND 4001),
  PRIMARY KEY (workspace_id, kind, channel, event_id),
  FOREIGN KEY (workspace_id, version) REFERENCES meridian.ledger_imports (workspace_id, version)
);
CREATE INDEX meridian_ledger_event_version ON meridian.ledger_events (workspace_id, version);
CREATE UNIQUE INDEX meridian_ledger_sale_line ON meridian.ledger_events (workspace_id, channel, (payload->>'orderId'), (payload->>'lineId'))
  WHERE kind = 'sale';
`;

const accessMigration = `
ALTER TABLE meridian.accounts ADD COLUMN access_suspended_at timestamptz;
CREATE INDEX meridian_session_account ON meridian.sessions (account_id);
`;

export const migrations = [
  { version: 1, sql: initialMigration },
  { version: 2, sql: ledgerMigration },
  { version: 3, sql: operationsMigration },
  { version: 4, sql: cashMigration },
  { version: 5, sql: purchasesMigration },
  { version: 6, sql: trialsMigration },
  { version: 7, sql: reviewsMigration },
  { version: 8, sql: meetingsMigration },
  { version: 9, sql: customerMigration },
  { version: 10, sql: commandMigration },
  { version: 11, sql: accessMigration },
  { version: 12, sql: integrationPersistenceMigration },
  { version: 13, sql: integrationHistoryProtectionMigration },
  { version: 14, sql: integrationCredentialsMigration },
  { version: 15, sql: integrationCredentialLifecycleMigration },
  { version: 16, sql: integrationWorkspaceIsolationMigration },
] as const;
export const schemaVersion = migrations[migrations.length - 1].version;
