// Additive v15 lifecycle fencing and credential-refresh recovery state. No credential values are stored here.
export const integrationCredentialLifecycleMigration = `
ALTER TABLE meridian.integration_sync_runs
  ADD COLUMN credential_generation integer;

-- Preserve the generation that was current when each historical run was created.
UPDATE meridian.integration_sync_runs r
SET credential_generation = c.credential_generation
FROM meridian.integration_connections c
WHERE r.workspace_id = c.workspace_id
  AND r.store_id = c.store_id
  AND r.sales_channel_id = c.sales_channel_id
  AND r.target_id = c.target_id
  AND r.provider_id = c.provider_id
  AND r.market = c.market
  AND r.external_account_id = c.external_account_id;

ALTER TABLE meridian.integration_sync_runs
  ALTER COLUMN credential_generation SET NOT NULL,
  ADD CONSTRAINT meridian_integration_sync_run_credential_generation_check
    CHECK (credential_generation BETWEEN 0 AND 2147483647);

CREATE TABLE meridian.integration_credential_refresh_leases (
  workspace_id uuid NOT NULL,
  store_id text NOT NULL,
  sales_channel_id text NOT NULL,
  target_id text NOT NULL,
  provider_id text NOT NULL,
  market text NOT NULL,
  external_account_id text NOT NULL,
  attempt_id uuid NOT NULL,
  lease_owner_id uuid,
  credential_generation integer NOT NULL CHECK (credential_generation BETWEEN 0 AND 2147483647),
  state text NOT NULL CHECK (state IN (
    'leased', 'provider_started', 'succeeded', 'safe_failure', 'recovery_required', 'cancelled', 'reauthorized'
  )),
  lease_expires_at timestamptz,
  failure_code text CHECK (failure_code IS NULL OR failure_code ~ '^[a-z0-9_]{1,80}$'),
  provider_token_rotation text NOT NULL CHECK (provider_token_rotation IN ('unknown', 'non_rotating', 'rotating')),
  provider_idempotency text NOT NULL CHECK (provider_idempotency IN ('unsupported', 'attempt_id')),
  uncertain_outcome text NOT NULL CHECK (uncertain_outcome = 'reauthorize'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id),
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
    REFERENCES meridian.integration_connections
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id),
  CHECK (
    (state IN ('leased', 'provider_started') AND lease_owner_id IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (state NOT IN ('leased', 'provider_started') AND lease_owner_id IS NULL AND lease_expires_at IS NULL)
  )
);
CREATE INDEX meridian_integration_credential_refresh_expiry
  ON meridian.integration_credential_refresh_leases (lease_expires_at)
  WHERE state IN ('leased', 'provider_started');
`;

export const integrationCredentialLifecycleRollbackSql = `
DROP TABLE meridian.integration_credential_refresh_leases;
ALTER TABLE meridian.integration_sync_runs
  DROP CONSTRAINT meridian_integration_sync_run_credential_generation_check;
ALTER TABLE meridian.integration_sync_runs DROP COLUMN credential_generation;
`;
