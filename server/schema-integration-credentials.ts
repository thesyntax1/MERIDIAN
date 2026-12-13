// Additive v14 credential vault. Key material is provided outside PostgreSQL; only AES-GCM envelopes are stored here.
export const integrationCredentialsMigration = `
ALTER TABLE meridian.integration_connections
  ADD COLUMN credential_revision integer,
  ADD COLUMN credential_generation integer NOT NULL DEFAULT 0 CHECK (credential_generation BETWEEN 0 AND 2147483647);
-- Earlier releases had no credential vault. Never preserve an unbacked "authorized" state after this migration.
UPDATE meridian.integration_connections SET status = 'reauth_required' WHERE status = 'authorized';

CREATE TABLE meridian.integration_credentials (
  workspace_id uuid NOT NULL,
  store_id text NOT NULL,
  sales_channel_id text NOT NULL,
  target_id text NOT NULL,
  provider_id text NOT NULL,
  market text NOT NULL,
  external_account_id text NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 2147483647),
  key_id text NOT NULL CHECK (key_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  nonce bytea NOT NULL CHECK (octet_length(nonce) = 12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 65536),
  auth_tag bytea NOT NULL CHECK (octet_length(auth_tag) = 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, revision),
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
    REFERENCES meridian.integration_connections
      (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id)
);

ALTER TABLE meridian.integration_connections
  ADD CONSTRAINT meridian_integration_connection_authorized_credential_check
  CHECK ((status = 'authorized' AND credential_revision IS NOT NULL AND credential_revision = credential_generation)
      OR (status <> 'authorized' AND credential_revision IS NULL));
ALTER TABLE meridian.integration_connections
  ADD CONSTRAINT meridian_integration_connection_credential_revision_fk
  FOREIGN KEY (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, credential_revision)
  REFERENCES meridian.integration_credentials
    (workspace_id, store_id, sales_channel_id, target_id, provider_id, market, external_account_id, revision)
  DEFERRABLE INITIALLY DEFERRED;
`;

// The guarded down migration removes only the empty v14 vault; the combined rollback then checks v13/v12.
export const integrationCredentialsRollbackSql = `
ALTER TABLE meridian.integration_connections
  DROP CONSTRAINT meridian_integration_connection_credential_revision_fk;
ALTER TABLE meridian.integration_connections
  DROP CONSTRAINT meridian_integration_connection_authorized_credential_check;
ALTER TABLE meridian.integration_connections DROP COLUMN credential_revision;
ALTER TABLE meridian.integration_connections DROP COLUMN credential_generation;
DROP TABLE meridian.integration_credentials;
`;
