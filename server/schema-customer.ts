export const customerMigration = `
CREATE TABLE meridian.customer_invites (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  email text NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  workspace_name text NOT NULL CHECK (length(workspace_name) BETWEEN 2 AND 70),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX meridian_customer_invites_active_email ON meridian.customer_invites (email) WHERE used_at IS NULL AND revoked_at IS NULL;
`;
