-- SQL/FK witnesses only, not application domain fixtures. Loaded inside the already checked,
-- offline disposable recovery transaction. The three accounts and pinned ledger come from the archive.
CREATE TEMP TABLE pilot_lifecycle_fixture ON COMMIT DROP AS
SELECT workspace_id AS workspace, id AS account, email, gen_random_uuid() AS inventory,
  gen_random_uuid() AS plan, gen_random_uuid() AS calendar, gen_random_uuid() AS purchase,
  '35450997-655d-4ea6-95c4-a6a48f8970a1'::uuid AS shared_reference, repeat('7',64) AS seal
FROM meridian.accounts;

INSERT INTO meridian.sessions(digest, account_id, expires_at)
SELECT encode(sha256(convert_to('lifecycle-expired:' || email, 'UTF8')), 'hex'), account, now() - interval '1 hour'
FROM pg_temp.pilot_lifecycle_fixture WHERE email = 'suspended@meridian-pilot.invalid';
INSERT INTO meridian.customer_invites(digest, email, workspace_name, expires_at, used_at)
SELECT encode(sha256(convert_to('lifecycle-used:' || f.email, 'UTF8')), 'hex'), f.email, w.name, now() + interval '1 hour', now()
FROM pg_temp.pilot_lifecycle_fixture f JOIN meridian.workspaces w ON w.id = f.workspace;
-- This historical invitation has the same label as the subject's workspace but no matching account.
INSERT INTO meridian.customer_invites(digest, email, workspace_name, expires_at, revoked_at)
SELECT repeat('8',64), 'pending@meridian-pilot.invalid', name, now() + interval '1 hour', now()
FROM meridian.workspaces w JOIN pg_temp.pilot_lifecycle_fixture f ON w.id = f.workspace WHERE f.email = 'suspended@meridian-pilot.invalid';
INSERT INTO meridian.auth_limits(digest, attempts, expires_at)
SELECT encode(sha256(convert_to('login:' || email, 'UTF8')), 'hex'), 1, now() + interval '15 minutes'
FROM pg_temp.pilot_lifecycle_fixture ON CONFLICT (digest) DO NOTHING;

INSERT INTO meridian.imports(id, workspace_id, account_id, kind, file_name, sha256, canonical_sha256, row_count, payload)
SELECT inventory, workspace, account, 'inventory', 'synthetic-lifecycle-inventory.csv', seal, seal, 1, '[]'
FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.stock_plans(id, workspace_id, account_id, inventory_id, canonical_sha256, digest, data_digest, source, files, inputs, report)
SELECT plan, workspace, account, inventory, seal, seal, seal, '{}', '[]', '{}', '{}' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.cash_calendars(id, workspace_id, account_id, ledger_version, stock_plan_id, digest, canonical_sha256, report)
SELECT calendar, workspace, account, 1, plan, seal, seal, '{}' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.cash_focus(workspace_id, account_id, calendar_id, revision)
SELECT workspace, account, calendar, 1 FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.purchase_orders(id, workspace_id, account_id, plan_id, inventory_id, request_id, command_digest, details)
SELECT purchase, workspace, account, plan, inventory, gen_random_uuid(), seal, '{}' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.purchase_events(workspace_id, order_id, account_id, revision, request_id, command_digest, effective_date, movement)
SELECT workspace, purchase, account, 1, gen_random_uuid(), seal, DATE '2024-11-18', '{"kind":"confirm","date":"2024-11-18"}'
FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.case_events(workspace_id, case_key, revision, request_id, account_id, command_digest, fingerprint, from_status, status, note, finding)
SELECT workspace, 'synthetic:lifecycle', 1, gen_random_uuid(), account, seal, seal, 'open', 'investigating', 'Synthetic witness', '{}'
FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.command_events(workspace_id, task_key, revision, account_id, request_id, command_digest, fingerprint, status, note, snapshot)
SELECT workspace, 'synthetic:lifecycle', 1, account, gen_random_uuid(), seal, seal, 'done', 'Synthetic witness', '{"key":"synthetic:lifecycle"}'
FROM pg_temp.pilot_lifecycle_fixture;

-- These composite keys deliberately reuse the same reference in every workspace.
INSERT INTO meridian.decision_trials(workspace_id, id, ledger_version, payload)
SELECT workspace, shared_reference, 1, '{}' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.decision_trial_events(workspace_id, trial_id, revision, request_id, command_digest, account_id, action, status, note)
SELECT workspace, shared_reference, 1, gen_random_uuid(), seal, account, 'create', 'draft', 'Synthetic witness' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.decision_trial_events(workspace_id, trial_id, revision, request_id, command_digest, account_id, action, status, note, measured_version, measurement)
SELECT workspace, shared_reference, 2, gen_random_uuid(), seal, account, 'measure', 'measured', 'Synthetic witness', 1, '{}' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.close_reviews(workspace_id, id, title, period_start, period_end, channel)
SELECT workspace, shared_reference, 'Synthetic witness', DATE '2024-11-18', DATE '2024-11-18', 'Trendyol' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.close_review_events(workspace_id, review_id, revision, request_id, command_digest, account_id, action, status, followup_on, note, basis_version, basis)
SELECT workspace, shared_reference, 1, gen_random_uuid(), seal, account, 'create', 'open', DATE '2024-11-19', 'Synthetic witness', 1, '{"scope":{"version":1}}'
FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.close_review_events(workspace_id, review_id, revision, request_id, command_digest, account_id, action, status, note, basis_version, checked_version)
SELECT workspace, shared_reference, 2, gen_random_uuid(), seal, account, 'finish', 'reviewed', 'Synthetic witness', 1, 1 FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.review_meetings(workspace_id, id, title, target_version, packet_seal, pins)
SELECT workspace, shared_reference, 'Synthetic witness', 1, seal, '[{}]' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.review_meeting_items(workspace_id, meeting_id, item_no, file_id, file_revision, initial_due,
  event_kind, event_channel, event_id, relation_reason, relation_change, proof_page)
SELECT f.workspace, f.shared_reference, 1, f.shared_reference, 1, DATE '2024-11-19', e.kind, e.channel, e.event_id, 'period', 'imported', 1
FROM pg_temp.pilot_lifecycle_fixture f
CROSS JOIN LATERAL (SELECT kind, channel, event_id FROM meridian.ledger_events WHERE workspace_id = f.workspace AND version = 1
  ORDER BY kind, channel, event_id LIMIT 1) e;
INSERT INTO meridian.review_meeting_events(workspace_id, meeting_id, revision, request_id, command_digest, account_id, action, note)
SELECT workspace, shared_reference, 1, gen_random_uuid(), seal, account, 'create', 'Synthetic witness' FROM pg_temp.pilot_lifecycle_fixture;
INSERT INTO meridian.review_meeting_events(workspace_id, meeting_id, revision, request_id, command_digest, account_id, action, item_no, item_state, followup_on, note)
SELECT workspace, shared_reference, 2, gen_random_uuid(), seal, account, 'wait', 1, 'waiting', DATE '2024-11-19', 'Synthetic witness'
FROM pg_temp.pilot_lifecycle_fixture;
