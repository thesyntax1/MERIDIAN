// Additive v8. A pinned docket owns only references and decisions, never copied finance events or ZIPs.
export const meetingsMigration = `
CREATE TABLE meridian.review_meetings (
  workspace_id uuid NOT NULL REFERENCES meridian.workspaces(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 4 AND 72),
  target_version integer NOT NULL,
  packet_seal text NOT NULL CHECK (packet_seal ~ '^[a-f0-9]{64}$'),
  pins jsonb NOT NULL CHECK (jsonb_typeof(pins) = 'array' AND jsonb_array_length(pins) BETWEEN 1 AND 8),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,id),
  FOREIGN KEY (workspace_id,target_version) REFERENCES meridian.ledger_imports (workspace_id,version)
);
CREATE TABLE meridian.review_meeting_items (
  workspace_id uuid NOT NULL,
  meeting_id uuid NOT NULL,
  item_no integer NOT NULL CHECK (item_no BETWEEN 1 AND 12),
  file_id uuid NOT NULL,
  file_revision integer NOT NULL,
  initial_due date NOT NULL CHECK (initial_due BETWEEN DATE '2000-01-01' AND DATE '2099-12-31'),
  event_kind text,
  event_channel text,
  event_id text,
  relation_reason text CHECK (relation_reason IN ('period','sale_anchor','reversal_anchor','batch_line','batch_source','cost_coverage')),
  relation_change text CHECK (relation_change IN ('imported','context')),
  proof_page integer CHECK (proof_page BETWEEN 1 AND 3000),
  PRIMARY KEY (workspace_id,meeting_id,item_no),
  UNIQUE (workspace_id,meeting_id,file_id,event_kind,event_channel,event_id),
  FOREIGN KEY (workspace_id,meeting_id) REFERENCES meridian.review_meetings (workspace_id,id),
  FOREIGN KEY (workspace_id,file_id,file_revision) REFERENCES meridian.close_review_events (workspace_id,review_id,revision),
  FOREIGN KEY (workspace_id,event_kind,event_channel,event_id) REFERENCES meridian.ledger_events (workspace_id,kind,channel,event_id),
  CHECK (num_nonnulls(event_kind,event_channel,event_id,relation_reason,relation_change,proof_page) IN (0,6))
);
CREATE UNIQUE INDEX review_meeting_file_once ON meridian.review_meeting_items (workspace_id,meeting_id,file_id) WHERE event_id IS NULL;
CREATE TABLE meridian.review_meeting_events (
  workspace_id uuid NOT NULL,
  meeting_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision BETWEEN 1 AND 120),
  request_id uuid NOT NULL,
  command_digest text NOT NULL CHECK (command_digest ~ '^[a-f0-9]{64}$'),
  account_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('create','archive','note','reschedule','wait','resume','resolve','reopen')),
  item_no integer,
  item_state text CHECK (item_state IN ('open','waiting','resolved')),
  followup_on date CHECK (followup_on BETWEEN DATE '2000-01-01' AND DATE '2099-12-31'),
  note text NOT NULL CHECK (length(note) BETWEEN 8 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id,meeting_id,revision),
  UNIQUE (workspace_id,request_id),
  FOREIGN KEY (workspace_id,meeting_id) REFERENCES meridian.review_meetings (workspace_id,id),
  FOREIGN KEY (workspace_id,meeting_id,item_no) REFERENCES meridian.review_meeting_items (workspace_id,meeting_id,item_no),
  FOREIGN KEY (workspace_id,account_id) REFERENCES meridian.accounts (workspace_id,id),
  CHECK ((action = 'create') = (revision = 1)),
  CHECK ((action IN ('create','archive')) = (item_no IS NULL)),
  CHECK ((item_no IS NULL) = (item_state IS NULL)),
  CHECK (((item_state IS NULL OR item_state = 'resolved') = (followup_on IS NULL)) IS TRUE),
  CHECK (action <> 'wait' OR item_state = 'waiting'),
  CHECK (action NOT IN ('resume','reopen') OR item_state = 'open'),
  CHECK (action <> 'resolve' OR item_state = 'resolved')
);
CREATE UNIQUE INDEX review_meeting_archive_once ON meridian.review_meeting_events (workspace_id,meeting_id) WHERE action = 'archive';
CREATE INDEX review_meeting_item_head ON meridian.review_meeting_events (workspace_id,meeting_id,item_no,revision DESC) WHERE item_no IS NOT NULL;
`;
