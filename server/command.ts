import { addDays } from "../lib/commerce";
import { agendaCalendar, agendaPage, buildAgenda } from "../lib/command/agenda";
import { commandDesk, fingerprint, guardCandidate, makeDeskModel, mergeTasks, purchaseCommandSignals, stockCommandSignals, validateTaskChange } from "../lib/command/daily";
import { guardKey, guardSignal } from "../lib/command/guard";
import { buildTaskJournal, taskHistoryCsv, taskHistoryPage } from "../lib/command/history";
import { maxRevision, readAgenda, readDeskEdit, readDeskQuery, readPayoutComparison, readReviewLocation, readTaskHistory } from "../lib/command/input";
import { CommandError, type Decision, type Task } from "../lib/command/model";
import { buildPayoutComparison, payoutComparisonCsv, payoutComparisonPage } from "../lib/command/payout-comparison";
import { recoveryCases, reviewBrief, reviewDetail, reviewStatementCsv } from "../lib/command/recovery";
import { runwaySignals, runwaySummary } from "../lib/command/runway";
import { overdueRows } from "../lib/purchases/journal";
import { hash, type SessionIdentity } from "./auth";
import { focusedCalendar } from "./cash";
import { readSnapshot, type Database, type Query } from "./database";
import { ledgerHead, validatedBook } from "./ledger/store";
import { planFeedCurrent, purchasePositions } from "./purchase-store";
import { activeInventory, latestStockPlan } from "./stock-plans";

const utc = () => new Date().toISOString().slice(0, 10);
const maxEvents = 5_000;
const decisionFields = "revision, fingerprint, status, snooze_until::text AS until, note, created_at, snapshot";
const fields = `${decisionFields}, command_digest`;
type DecisionRow = { revision: number; fingerprint: string; status: Decision["status"]; until: string | null; note: string; created_at: string | Date; snapshot: Task };
type Row = DecisionRow & { command_digest: string };
const decision = (r: DecisionRow): Decision => ({ revision: r.revision, fingerprint: r.fingerprint, status: r.status, until: r.until, note: r.note, at: new Date(r.created_at).toISOString(), task: r.snapshot });
async function tails(db: Query, identity: SessionIdentity) {
  const { rows } = await db.query<DecisionRow>(`SELECT DISTINCT ON (task_key) ${decisionFields} FROM meridian.command_events WHERE workspace_id = $1 ORDER BY task_key, revision DESC`, [identity.workspace.id]);
  return rows.map(decision);
}
async function model(db: Query, identity: SessionIdentity, today: string) {
  const head = await ledgerHead(db, identity), book = await validatedBook(db, identity, head);
  const inventory = await activeInventory(db, identity), plan = await latestStockPlan(db, identity), purchases = await purchasePositions(db, identity, undefined, today);
  const current = !!plan && plan.source.revision === inventory?.revision && plan.report.asOf <= today
    && plan.report.rows.some((r) => addDays(plan.report.asOf, r.horizon) >= today)
    && await planFeedCurrent(db, identity, plan);
  const saved = await focusedCalendar(db, identity), runway = runwaySummary(saved, head, inventory?.revision ?? null, today);
  return makeDeskModel(book, head, today, current ? "ready" : plan ? "stale" : "absent", purchases.filter((p) => overdueRows(p, today).length > 0).length,
    [...(current ? stockCommandSignals(plan.report, plan.receipt.id, today) : []), ...purchaseCommandSignals(purchases, today), ...runwaySignals(saved, runway)], runway);
}
export async function readCustomerCommand(db: Database, identity: SessionIdentity, query: URLSearchParams, today = utc()) {
  if (query.has("agenda")) {
    const pick = readAgenda(query);
    return readSnapshot(db, async (tx) => {
      const basis = await model(tx, identity, today);
      const tasks = mergeTasks(basis, await tails(tx, identity), "balanced", hash);
      const current = buildAgenda(tasks, { today, head: basis.head, mode: "private", namespace: identity.workspace.id }, pick.days, hash);
      return pick.format === "ics" ? { ics: agendaCalendar(current, pick.stamp, hash) } : { agenda: agendaPage(current, pick) };
    });
  }
  if (query.has("history")) {
    const { csv, page, ...scope } = readTaskHistory(query);
    // One indexed prefix read from the append-only journal. Do not use live task eligibility or re-read the ledger.
    const { rows } = await db.query<DecisionRow>(`SELECT ${decisionFields} FROM meridian.command_events
      WHERE workspace_id = $1 AND task_key = $2 AND revision <= $3 ORDER BY revision`, [identity.workspace.id, scope.key, scope.through]);
    const journal = buildTaskJournal(rows.map(decision), scope, "private");
    return csv ? { csv: taskHistoryCsv(journal) } : { history: taskHistoryPage(journal, page) };
  }
  if (query.has("compare")) {
    const { csv, ...pick } = readPayoutComparison(query, today);
    return readSnapshot(db, async (tx) => {
      if (pick.after > await ledgerHead(tx, identity)) throw new CommandError("That ledger version isn't in this workspace.", 404);
      const comparison = buildPayoutComparison(await validatedBook(tx, identity, pick.after), pick);
      return csv ? { csv: payoutComparisonCsv(comparison, "private") } : { comparison: payoutComparisonPage(comparison, pick.page) };
    });
  }
  if (query.has("review")) {
    const pick = readReviewLocation(query, today);
    return readSnapshot(db, async (tx) => {
      if (pick.version > await ledgerHead(tx, identity)) throw new CommandError("That ledger version isn't in this workspace.", 404);
      const book = await validatedBook(tx, identity, pick.version), recovery = recoveryCases(book, pick.version, pick.to);
      const found = recovery.entries.get(pick.key);
      if (!found) throw new CommandError("That payout review isn't present at this cutoff in your workspace.", 404);
      if (pick.format === "brief") return { brief: reviewBrief(book, found.item, found.batch, false) };
      if (pick.format === "csv") return { csv: reviewStatementCsv(book, found.item, found.batch, "private") };
      return { review: reviewDetail(book, found.item, found.batch, pick) };
    });
  }
  const pick = readDeskQuery(query);
  return readSnapshot(db, async (tx) => ({ desk: commandDesk(await model(tx, identity, today), await tails(tx, identity), pick, hash) }));
}
export async function changeCustomerCommand(db: Database, identity: SessionIdentity, raw: Record<string, unknown>, today = utc()) {
  const edit = readDeskEdit(raw), digest = hash(JSON.stringify(edit));
  const workspace = identity.workspace.id;
  return db.transaction(async (tx) => {
    // Same workspace lock as ledger imports and operational writers. Rebuild source facts before writing.
    await tx.query("SELECT id FROM meridian.workspaces WHERE id = $1 FOR UPDATE", [workspace]);
    const { rows: [prior] } = await tx.query<Row>(`SELECT ${fields} FROM meridian.command_events WHERE workspace_id = $1 AND request_id = $2`, [workspace, edit.requestId]);
    if (prior) {
      if (prior.command_digest !== digest) throw new CommandError("That operation was already used for a different change.", 409);
      return { saved: decision(prior), duplicate: true };
    }
    const snapshot = await model(tx, identity, today), history = await tails(tx, identity);
    let current, status, until, note;
    if (edit.action === "task") {
      current = mergeTasks(snapshot, history, "balanced", hash).find((t) => t.task.key === edit.key);
      if (!current) throw new CommandError("This task is not present in your workspace. Refresh the desk.", 404);
      validateTaskChange(current, edit, today);
      ({ status, until, note } = edit);
    } else {
      const key = guardKey(edit.position.channel, edit.position.sku), basis = guardCandidate(snapshot, edit);
      const previous = history.find((e) => e.task.key === key);
      const candidate = fingerprint(guardSignal(edit.position, basis), hash);
      if ((previous?.revision ?? 0) !== edit.revision) throw new CommandError("The saved campaign changed. Refresh before pinning a new check.", 409);
      if (previous?.fingerprint === candidate.fingerprint) throw new CommandError("This campaign is already in Daily Command. Reopen its task if you want to review it again.", 409);
      current = { ...candidate, revision: edit.revision };
      status = "open"; until = null; note = "Campaign assumptions pinned for review.";
    }
    const { rows: [count] } = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM meridian.command_events WHERE workspace_id = $1", [workspace]);
    if (current.revision >= maxRevision || count.n >= maxEvents) throw new CommandError("The decision journal limit was reached.", 409);
    const { rows: [saved] } = await tx.query<Row>(`INSERT INTO meridian.command_events (workspace_id, task_key, revision, account_id, request_id, command_digest, fingerprint, status, snooze_until, note, snapshot)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING ${fields}`,
    [workspace, current.task.key, current.revision + 1, identity.accountId, edit.requestId, digest, current.fingerprint, status, until, note, JSON.stringify(current.task)]);
    return { saved: decision(saved), duplicate: false };
  });
}
