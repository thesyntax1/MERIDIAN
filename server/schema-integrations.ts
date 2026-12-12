// Additive v12 integration persistence. Secrets and provider payloads are intentionally excluded.
export const integrationPersistenceMigration = `
CREATE TABLE meridian.integration_connections (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  store_id text NOT NULL CHECK (length(store_id) BETWEEN 1 AND 128),
  sales_channel_id text NOT NULL CHECK (length(sales_channel_id) BETWEEN 1 AND 160),
  target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 160),
  provider_id text NOT NULL CHECK (length(provider_id) BETWEEN 1 AND 160),
  market text NOT NULL CHECK (length(market) BETWEEN 1 AND 80),
  external_account_id text NOT NULL CHECK (length(external_account_id) BETWEEN 1 AND 256),
  status text NOT NULL DEFAULT 'pending_authorization'
    CHECK (status IN ('pending_authorization', 'authorized', 'reauth_required', 'revoked', 'disabled')),
  authentication_method text NOT NULL
    CHECK (authentication_method IN ('api_key', 'http_basic', 'oauth2', 'oauth1', 'signed_request', 'custom')),
  api_version text CHECK (api_version IS NULL OR length(api_version) BETWEEN 1 AND 80),
  granted_scopes jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(granted_scopes) = 'array' AND jsonb_array_length(granted_scopes) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_successful_sync_at timestamptz,
  UNIQUE (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
);
CREATE INDEX meridian_integration_connection_history
  ON meridian.integration_connections (workspace_id, updated_at DESC);

CREATE TABLE meridian.integration_sync_runs (
  workspace_id uuid NOT NULL,
  run_id text NOT NULL CHECK (length(run_id) BETWEEN 1 AND 128),
  store_id text NOT NULL CHECK (length(store_id) BETWEEN 1 AND 128),
  sales_channel_id text NOT NULL CHECK (length(sales_channel_id) BETWEEN 1 AND 160),
  target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 160),
  provider_id text NOT NULL CHECK (length(provider_id) BETWEEN 1 AND 160),
  market text NOT NULL CHECK (length(market) BETWEEN 1 AND 80),
  external_account_id text NOT NULL CHECK (length(external_account_id) BETWEEN 1 AND 256),
  resource text NOT NULL CHECK (resource IN (
    'orders', 'products', 'inventory', 'refunds', 'fees', 'shipping_costs', 'settlements', 'payouts',
    'advertising', 'product_costs', 'taxes', 'transactions', 'exchange_rates'
  )),
  status text NOT NULL CHECK (status IN ('running', 'completed', 'blocked', 'failed', 'cancelled')),
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  pages_read integer NOT NULL DEFAULT 0 CHECK (pages_read >= 0),
  source_records integer NOT NULL DEFAULT 0 CHECK (source_records >= 0),
  normalized_records integer NOT NULL DEFAULT 0 CHECK (normalized_records >= 0),
  inserted_records integer NOT NULL DEFAULT 0 CHECK (inserted_records >= 0),
  unchanged_records integer NOT NULL DEFAULT 0 CHECK (unchanged_records >= 0),
  updated_records integer NOT NULL DEFAULT 0 CHECK (updated_records >= 0),
  warning_count integer NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  failure_code text CHECK (failure_code IS NULL OR failure_code ~ '^[a-z0-9_]{1,80}$'),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  last_retry_code text CHECK (last_retry_code IS NULL OR last_retry_code IN ('rate_limited', 'temporary_failure', 'provider_unavailable')),
  last_retry_at timestamptz,
  retry_scheduled_at timestamptz,
  retry_delay_ms integer CHECK (retry_delay_ms IS NULL OR retry_delay_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, run_id),
  UNIQUE (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource),
  CHECK ((status = 'running' AND finished_at IS NULL) OR (status <> 'running' AND finished_at IS NOT NULL)),
  CHECK ((retry_count = 0 AND last_retry_code IS NULL AND last_retry_at IS NULL AND retry_delay_ms IS NULL)
    OR (retry_count > 0 AND last_retry_code IS NOT NULL AND last_retry_at IS NOT NULL AND retry_delay_ms IS NOT NULL)),
  CHECK (retry_scheduled_at IS NULL OR status = 'running'),
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
    REFERENCES meridian.integration_connections
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
);
CREATE INDEX meridian_integration_run_history ON meridian.integration_sync_runs (workspace_id, started_at DESC);
CREATE INDEX meridian_integration_run_retry ON meridian.integration_sync_runs (status, retry_scheduled_at)
  WHERE retry_scheduled_at IS NOT NULL;

CREATE TABLE meridian.integration_checkpoints (
  workspace_id uuid NOT NULL,
  store_id text NOT NULL CHECK (length(store_id) BETWEEN 1 AND 128),
  sales_channel_id text NOT NULL CHECK (length(sales_channel_id) BETWEEN 1 AND 160),
  target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 160),
  provider_id text NOT NULL CHECK (length(provider_id) BETWEEN 1 AND 160),
  market text NOT NULL CHECK (length(market) BETWEEN 1 AND 80),
  external_account_id text NOT NULL CHECK (length(external_account_id) BETWEEN 1 AND 256),
  resource text NOT NULL CHECK (resource IN (
    'orders', 'products', 'inventory', 'refunds', 'fees', 'shipping_costs', 'settlements', 'payouts',
    'advertising', 'product_costs', 'taxes', 'transactions', 'exchange_rates'
  )),
  cursor text CHECK (cursor IS NULL OR length(cursor) BETWEEN 1 AND 4096),
  watermark text CHECK (watermark IS NULL OR length(watermark) BETWEEN 1 AND 256),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource),
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
    REFERENCES meridian.integration_connections
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
);

CREATE TABLE meridian.integration_records (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  store_id text NOT NULL CHECK (length(store_id) BETWEEN 1 AND 128),
  sales_channel_id text NOT NULL CHECK (length(sales_channel_id) BETWEEN 1 AND 160),
  target_id text NOT NULL CHECK (length(target_id) BETWEEN 1 AND 160),
  provider_id text NOT NULL CHECK (length(provider_id) BETWEEN 1 AND 160),
  market text NOT NULL CHECK (length(market) BETWEEN 1 AND 80),
  external_account_id text NOT NULL CHECK (length(external_account_id) BETWEEN 1 AND 256),
  resource text NOT NULL CHECK (resource IN (
    'orders', 'products', 'inventory', 'refunds', 'fees', 'shipping_costs', 'settlements', 'payouts',
    'advertising', 'product_costs', 'taxes', 'transactions', 'exchange_rates'
  )),
  kind text NOT NULL CHECK (kind IN (
    'order', 'order_item', 'refund', 'product', 'inventory_level', 'fee', 'shipping_cost', 'settlement',
    'payout', 'advertising_spend', 'product_cost', 'tax', 'financial_transaction', 'fx_rate'
  )),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 512),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 2048),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  record_revision integer NOT NULL CHECK (record_revision >= 1),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  first_run_id text NOT NULL,
  last_run_id text NOT NULL,
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, idempotency_key),
  UNIQUE (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, kind, external_id),
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
    REFERENCES meridian.integration_connections
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id),
  FOREIGN KEY (workspace_id, first_run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
    REFERENCES meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource),
  FOREIGN KEY (workspace_id, last_run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
    REFERENCES meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource),
  CHECK (
    (resource = 'orders' AND kind IN ('order', 'order_item')) OR
    (resource = 'products' AND kind = 'product') OR
    (resource = 'inventory' AND kind = 'inventory_level') OR
    (resource = 'refunds' AND kind = 'refund') OR
    (resource = 'fees' AND kind = 'fee') OR
    (resource = 'shipping_costs' AND kind = 'shipping_cost') OR
    (resource = 'settlements' AND kind = 'settlement') OR
    (resource = 'payouts' AND kind = 'payout') OR
    (resource = 'advertising' AND kind = 'advertising_spend') OR
    (resource = 'product_costs' AND kind = 'product_cost') OR
    (resource = 'taxes' AND kind = 'tax') OR
    (resource = 'transactions' AND kind = 'financial_transaction') OR
    (resource = 'exchange_rates' AND kind = 'fx_rate')
  )
);
CREATE INDEX meridian_integration_record_recent ON meridian.integration_records (workspace_id, resource, updated_at DESC);

CREATE TABLE meridian.integration_record_history (
  workspace_id uuid NOT NULL,
  record_id uuid NOT NULL,
  record_revision integer NOT NULL CHECK (record_revision >= 1),
  run_id text NOT NULL,
  store_id text NOT NULL,
  sales_channel_id text NOT NULL,
  target_id text NOT NULL,
  provider_id text NOT NULL,
  market text NOT NULL,
  external_account_id text NOT NULL,
  resource text NOT NULL,
  change_kind text NOT NULL CHECK (change_kind IN ('inserted', 'updated')),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  record jsonb NOT NULL CHECK (jsonb_typeof(record) = 'object'),
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, record_id, record_revision),
  FOREIGN KEY (workspace_id, record_id) REFERENCES meridian.integration_records (workspace_id, id),
  FOREIGN KEY (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
    REFERENCES meridian.integration_sync_runs
      (workspace_id, run_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, resource)
);
CREATE INDEX meridian_integration_record_history_recent
  ON meridian.integration_record_history (workspace_id, record_id, record_revision DESC);
`;

// Down is deliberately explicit and is only executed by the guarded rollback helper.
export const integrationPersistenceRollbackSql = `
DROP TABLE meridian.integration_record_history;
DROP TABLE meridian.integration_records;
DROP TABLE meridian.integration_checkpoints;
DROP TABLE meridian.integration_sync_runs;
DROP TABLE meridian.integration_connections;
`;
