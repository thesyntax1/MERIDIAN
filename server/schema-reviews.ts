// A dossier has one fixed period/channel. Its evidence and decisions are append-only revisions.
export const reviewsMigration = `
CREATE TABLE meridian.close_reviews (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 4 AND 84),
  period_start date NOT NULL CHECK (period_start >= DATE '2000-01-01'),
  period_end date NOT NULL CHECK (period_end <= DATE '2099-12-31' AND period_end - period_start BETWEEN 0 AND 89),
  channel text NOT NULL CHECK (channel IN ('all','Trendyol','Hepsiburada','Web mağazası')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  UNIQUE (workspace_id,period_start,period_end,channel)
);
CREATE TABLE meridian.close_review_events (
  workspace_id uuid NOT NULL,
  review_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 60),
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
  account_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create','note','reschedule','wait','resume','finish','rebase')),
  status text NOT NULL CHECK (status IN ('open','waiting','reviewed')),
  followup_on date CHECK (followup_on BETWEEN DATE '2000-01-01' AND DATE '2099-12-31'),
  note text NOT NULL CHECK (length(note) BETWEEN 8 AND 600),
  basis_version integer NOT NULL,
  basis jsonb,
  checked_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,review_id,revision),
  UNIQUE (workspace_id,request_id),
  FOREIGN KEY (workspace_id,review_id) REFERENCES meridian.close_reviews (workspace_id,id),
  FOREIGN KEY (workspace_id,account_id) REFERENCES meridian.accounts (workspace_id,id),
  FOREIGN KEY (workspace_id,basis_version) REFERENCES meridian.ledger_imports (workspace_id,version),
  FOREIGN KEY (workspace_id,checked_version) REFERENCES meridian.ledger_imports (workspace_id,version),
  CHECK ((status = 'reviewed') = (followup_on IS NULL)),
  CHECK ((revision = 1) = (action = 'create')),
  CHECK ((action IN ('create','rebase')) = (basis IS NOT NULL)),
  CHECK (basis IS NULL OR (jsonb_typeof(basis) = 'object' AND basis->'scope'->>'version' = basis_version::text) IS TRUE),
  CHECK ((action = 'finish') = (checked_version IS NOT NULL)),
  CHECK (checked_version IS NULL OR checked_version >= basis_version),
  CHECK ((action = 'finish') = (status = 'reviewed')),
  CHECK (action <> 'wait' OR status = 'waiting'),
  CHECK (action NOT IN ('create','resume','rebase') OR status = 'open')
);
`;
