export const purchasesMigration = `
CREATE TABLE meridian.purchase_orders (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  account_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  inventory_id uuid NOT NULL,
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[0-9a-f]{64}$'),
  sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE NOT NULL,
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, request_id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id),
  FOREIGN KEY (workspace_id, plan_id) REFERENCES meridian.stock_plans (workspace_id, id),
  FOREIGN KEY (workspace_id, inventory_id) REFERENCES meridian.imports (workspace_id, id)
);
CREATE INDEX meridian_purchase_latest ON meridian.purchase_orders (workspace_id, sequence DESC);

CREATE TABLE meridian.purchase_events (
  workspace_id uuid NOT NULL,
  order_id uuid NOT NULL,
  account_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 360),
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[0-9a-f]{64}$'),
  effective_date date NOT NULL CHECK (effective_date BETWEEN DATE '2000-01-01' AND DATE '2099-12-31'),
  movement jsonb NOT NULL CHECK (jsonb_typeof(movement) = 'object' AND ((movement->>'kind' IN ('confirm','receive','cancel','reschedule','void')) AND (movement->>'date')::date = effective_date) IS TRUE),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, order_id, revision),
  UNIQUE (workspace_id, request_id),
  FOREIGN KEY (workspace_id, order_id) REFERENCES meridian.purchase_orders (workspace_id, id),
  FOREIGN KEY (workspace_id, account_id) REFERENCES meridian.accounts (workspace_id, id)
);
`;
