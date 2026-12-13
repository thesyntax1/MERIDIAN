import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { agendaParams, type AgendaScope, type AgendaView } from "../lib/command/agenda";
import { historyParams, type TaskHistory } from "../lib/command/history";
import type { CommandDesk, ReviewDetail, TaskEdit } from "../lib/command/model";
import { commandGuardExample } from "../lib/command/sample";
import { ledgerHeaders } from "../lib/ledger/input";
import type { LedgerFile } from "../lib/ledger/model";
import type { PayoutComparison } from "../lib/command/payout-comparison";
import { sampleFiles } from "../lib/ledger/sample";
import { samplePlanFiles, sampleSettings, sampleStockCsv, sampleStockDate } from "../lib/replenishment/sample";
import { readSession, registerAccount, type SessionIdentity } from "./auth";
import { changeCustomerCommand, readCustomerCommand } from "./command";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { issueCustomerInvite, redeemCustomerInvite } from "./customer-invites";
import { readCustomerLedger } from "./customer-ledger";
import { commitLedger, previewLedger } from "./ledger/store";
import { createPurchase, movePurchase } from "./purchases";
import { migrations } from "./schema";
import { previewStockPlan, saveStockPlan } from "./stock-plans";
import { saveImport } from "./workspaces";

const password = "safe-only-in-a-test";

async function exercise(db: Database, concurrent: boolean) {
  const id = randomUUID(), today = "2026-11-18", key = "recovery:ty:TY-1114-A";
  const a = (await registerAccount(db, { name: "Synthetic Desk A", email: `command-a-${id}@example.invalid`, password })).identity;
  const b = (await registerAccount(db, { name: "Synthetic Desk B", email: `command-b-${id}@example.invalid`, password })).identity;
  const query = (str = "") => new URLSearchParams(str);
  const read = async (qs = "", day = today): Promise<CommandDesk> => (await readCustomerCommand(db, a, query(qs), day) as { desk: CommandDesk }).desk;
  const journal = async (identity: SessionIdentity, through: number, taskKey = key, day = today) =>
    (await readCustomerCommand(db, identity, historyParams({ key: taskKey, through }, 1), day) as { history: TaskHistory }).history;
  const journalCsv = async (identity: SessionIdentity, through: number) =>
    (await readCustomerCommand(db, identity, historyParams({ key, through }, "csv"), today) as { csv: string }).csv;
  const agenda = async (identity: SessionIdentity, day = today) => (await readCustomerCommand(db, identity, query("agenda=1&days=7"), day) as { agenda: AgendaView }).agenda;
  const calendar = async (identity: SessionIdentity, scope: AgendaScope, day = today) =>
    (await readCustomerCommand(db, identity, agendaParams(scope, "ics"), day) as { ics: string }).ics;
  const update = (raw: Record<string, unknown>, day = today) => changeCustomerCommand(db, a, raw, day);
  const importA = async (files: LedgerFile[]) => {
    const preview = await previewLedger(db, a, { files });
    return commitLedger(db, a, { files, digest: preview.digest, baseVersion: preview.baseVersion });
  };
  const one = (kind: LedgerFile["kind"], row: string): LedgerFile => ({ kind, name: `cmd-${kind}.csv`, csv: `${ledgerHeaders[kind].join(",")}\n${row}\n` });
  assert.equal((await read()).recoveryTotals.platformBelow, null);
  assert.equal((await read()).tasks.count, 0);
  await importA(sampleFiles);
  const initial = await read(), task = initial.tasks.items.find((t) => t.task.key === key)!;
  assert.equal(task.task.impact, 1690);
  const reviewQuery = query(`review=${key}&version=1&to=${today}`);
  const evidence = (await readCustomerCommand(db, a, reviewQuery, today) as { review: ReviewDetail }).review;
  assert.equal(evidence.item.bankDelta, -400);
  await assert.rejects(readCustomerCommand(db, b, reviewQuery, today), { status: 404 });
  const statementQuery = query(`${reviewQuery}&format=csv`);
  const statementCsv = async (identity: SessionIdentity) => (await readCustomerCommand(db, identity, statementQuery, today) as { csv: string }).csv;
  const statement = await statementCsv(a);
  assert.match(statement, /private,MERIDIAN-STATEMENT-BRIDGE-1/);
  assert.match(statement, /summary,lower_line_total,TRY,-16\.90/);
  const filtered = (await readCustomerCommand(db, a, query(`${reviewQuery}&lineFilter=unpaired`), today) as { review: ReviewDetail }).review;
  assert.deepEqual(filtered.statement, evidence.statement);
  assert.deepEqual(filtered.lines.items.map(({ expected, delta, paired }) => [expected, delta, paired]), [[null, -489, false]]);
  assert.deepEqual(filtered.records, evidence.records);
  assert.deepEqual(await read(), initial);
  await assert.rejects(statementCsv(b), { status: 404 });
  await assert.rejects(readCustomerCommand(db, a, query(`${statementQuery}&linePage=1`), today), { status: 400 });
  await assert.rejects(readCustomerCommand(db, a, query(`${reviewQuery}&lineFilter=unpaired&lineFilter=higher`), today), { status: 400 });
  const taskEdit: TaskEdit = { action: "task", key, revision: 0, fingerprint: task.fingerprint, status: "snoozed", until: "2026-11-20", note: "Wait for the next bank observation", requestId: randomUUID() };
  await assert.rejects(changeCustomerCommand(db, b, taskEdit, today), { status: 404 });
  await assert.rejects(journal(a, 1), { status: 404 });
  const snooze = await update(taskEdit);
  assert.equal(snooze.saved.revision, 1); assert.equal(snooze.saved.status, "snoozed");
  assert.equal((await update(taskEdit)).duplicate, true);
  await assert.rejects(update({ ...taskEdit, note: "That request has different content" }), { status: 409 });
  assert.equal((await read("taskFilter=snoozed")).tasks.items[0].until, "2026-11-20");
  const dated = await agenda(a), reminders = await calendar(a, dated.scope);
  assert.deepEqual(dated.rows.items.map((r) => [r.key, r.day, r.dateKind]), [[key, "2026-11-20", "snooze"]]);
  assert.equal(dated.counts.returns, 1);
  assert.match(reminders, /DTSTART;VALUE=DATE:20261120/);
  assert.doesNotMatch(reminders, /TY-1114-A|Wait for the next bank observation|Synthetic Desk A/);
  assert.equal(await calendar(a, dated.scope), reminders);
  assert.equal((await agenda(b)).rows.count, 0);
  await assert.rejects(calendar(b, dated.scope), { status: 409 });
  await assert.rejects(calendar(a, dated.scope, "2026-11-20"), { status: 409 });
  assert.equal((await agenda(a, "2026-11-20")).counts.returns, 0);
  for (const qs of ["agenda=1&workspace=other", "agenda=1&history=recovery:ty:TY-1114-A", "agenda=1&format=ics", "agenda=1&agenda=1"]) {
    await assert.rejects(readCustomerCommand(db, a, query(qs), today), { status: 400 });
  }
  assert.equal((await read("", "2026-11-20")).tasks.items.find((t) => t.task.key === key)?.state, "open");
  const snoozeJournal = await journal(a, 1), snoozeCsv = await journalCsv(a, 1);
  assert.deepEqual([snoozeJournal.mode, snoozeJournal.recordedStatus, snoozeJournal.basisChanges, snoozeJournal.decisions.items[0].until], ["private", "snoozed", 0, "2026-11-20"]);
  assert.deepEqual(await journal(a, 1, key, "2026-11-20"), snoozeJournal, "expiry changes the live state, not the saved journal");
  await assert.rejects(journal(a, 2), { status: 404 });
  await assert.rejects(journal(b, 1), { status: 404 });

  await assert.rejects(update({ ...taskEdit, requestId: randomUUID(), status: "done", until: null }), { status: 409 });

  const guard = { action: "guard", position: { sku: "SKU-T01", channel: "Trendyol", version: 1, costSource: "ledger", input: { ...commandGuardExample, cost: 8125, proposed: 10000 } }, revision: 0, requestId: randomUUID() };
  await assert.rejects(update({ ...guard, position: { ...guard.position, input: { ...guard.position.input, cost: 8000 } } }), { status: 409 });
  const pinned = await update(guard);
  assert.equal(pinned.saved.task.key, "guard:ty:SKU-T01");
  assert.equal(pinned.saved.task.source.type, "guard");
  assert.equal((await read()).guardRevisions[pinned.saved.task.key], 1);
  assert.deepEqual((await journal(a, 1, pinned.saved.task.key)).decisions.items[0].task.source, pinned.saved.task.source);

  assert.equal((await update(guard)).duplicate, true);
  await assert.rejects(changeCustomerCommand(db, b, guard, today), { status: 409 });
  await assert.rejects(update({ ...guard, revision: 1, requestId: randomUUID() }), /already in Daily Command/);
  const current: TaskEdit = { ...taskEdit, revision: 1, requestId: randomUUID(), status: "done", until: null, note: "Checked independent statement references" };
  if (concurrent) {
    const outcome = await Promise.allSettled([update(current), update({ ...current, status: "dismissed", requestId: randomUUID() })]);
    assert.equal(outcome.filter((v) => v.status === "fulfilled").length, 1);
  } else await update(current);
  const closed = (await read("taskFilter=closed")).tasks.items.find((x) => x.task.key === key)!;
  assert.equal(closed.revision, 2);
  assert.equal(closed.last?.note, current.note);
  assert.equal((await agenda(a)).counts.returns, 0);
  await assert.rejects(calendar(a, dated.scope), { status: 409 });
  // Unrelated ledger events don't invalidate a closed payout task.
  await importA([one("sale", "CMD-OTHER,2026-11-18,Hepsiburada,OTHER,1,SKU-OTHER,Other item,1,65.18,0")]);
  assert.equal((await read("taskFilter=closed")).tasks.items.find((x) => x.task.key === key)?.fingerprint, task.fingerprint);
  await assert.rejects(update({ ...guard, requestId: randomUUID(), revision: 1 }), { status: 409 });
  await importA([one("transfer", "CMD-NEWBANK,2026-11-18,Trendyol,TY-1114-A,4.00")]);
  const reopened = (await read()).tasks.items.find((x) => x.task.key === key)!;
  assert.equal(reopened.state, "open"); assert.equal(reopened.changed, true);
  assert.equal((await read()).recovery.items.find((x) => x.key === key)?.bankDelta, 0);
  const preChangeJournal = await journal(a, 2);
  await assert.rejects(journal(a, 3), { status: 404 });
  assert.equal(preChangeJournal.basisChanges, 0, "a changed live source is not a saved revision");
  const change = await update({ ...current, revision: 2, fingerprint: reopened.fingerprint, requestId: randomUUID(), note: "Checked the new bank observation; statement still differs" });
  const afterChange = await journal(a, 3);
  assert.equal(afterChange.basisChanges, 1);
  assert.deepEqual(afterChange.decisions.items.map((d) => [d.revision, d.evidence]), [[3, "changed"], [2, "unchanged"], [1, "first"]]);
  assert.deepEqual(afterChange.decisions.items[0].task.source, change.saved.task.source);
  assert.deepEqual(await journal(a, 2), preChangeJournal);
  assert.deepEqual(await journal(a, 1), snoozeJournal);
  assert.equal(await journalCsv(a, 1), snoozeCsv);

  assert.equal((await readCustomerCommand(db, a, reviewQuery, today) as { review: ReviewDetail }).review.item.bankDelta, -400);
  assert.equal(await statementCsv(a), statement);
  assert.equal((await readCustomerCommand(db, b, query(), today) as { desk: CommandDesk }).desk.tasks.count, 0);
  const bFile = [one("transfer", "CMD-BBANK,2026-11-18,Trendyol,TY-1114-A,25.55")];
  const bReview = await previewLedger(db, b, { files: bFile });
  await commitLedger(db, b, { files: bFile, digest: bReview.digest, baseVersion: bReview.baseVersion });
  const sameId = (await readCustomerCommand(db, b, reviewQuery, today) as { review: ReviewDetail }).review;
  assert.deepEqual([sameId.item.expected, sameId.item.posted, sameId.item.bank, sameId.item.bankDelta], [null, null, 2555, null]);
  const otherStatement = await statementCsv(b);
  assert.match(otherStatement, /summary,statement_minus_expected,TRY,,/);
  assert.doesNotMatch(otherStatement, /TY-61001|,line,/);
  const compare = query(`compare=${key}&before=1&after=3&to=${today}`);
  const comparison = async (identity: SessionIdentity, q: URLSearchParams) => (await readCustomerCommand(db, identity, q, today) as { comparison: PayoutComparison }).comparison;
  const pinnedComparison = await comparison(a, compare);
  assert.deepEqual([pinnedComparison.before?.bankDelta, pinnedComparison.after.bankDelta, pinnedComparison.after.platformDelta], [-400, 0, -1690]);
  assert.deepEqual(pinnedComparison.records.items.map((r) => [r.id, r.version, r.payoutAmount]), [["CMD-NEWBANK", 3, 400]]);
  await assert.rejects(comparison(b, compare), { status: 404 });
  const extraB = [one("transfer", "CMD-BBANK2,2026-11-18,Trendyol,TY-1114-A,5.00")];
  await commitLedger(db, b, { files: extraB, ...(await previewLedger(db, b, { files: extraB })) });
  const bCompared = await comparison(b, query(`compare=${key}&before=1&after=2&to=${today}`));
  assert.deepEqual([bCompared.before?.bank, bCompared.after.bank, bCompared.after.bankDelta, bCompared.records.items[0].id], [2555, 3055, null, "CMD-BBANK2"]);
  const csv = async () => (await readCustomerCommand(db, a, query(`${compare}&format=csv`), today) as { csv: string }).csv;
  const pinnedCsv = await csv();
  assert.match(pinnedCsv, /private,MERIDIAN-PAYOUT-COMPARISON-1/);
  const missingKey = "recovery:ty:TY-1117-C", missing = (await read()).tasks.items.find((t) => t.task.key === missingKey)!;
  await update({ ...current, key: missingKey, revision: 0, fingerprint: missing.fingerprint, requestId: randomUUID(), note: "Checked the payout reference" });
  const missingJournal = await journal(a, 1, missingKey);
  await importA([one("transfer", [
    "CMD-V4-NEWBANK,2026-11-18,Trendyol,TY-1114-A,1.00",
    "CMD-FILLBANK,2026-11-18,Trendyol,TY-1117-C,150.00",
  ].join("\n"))]);
  assert.equal((await read("taskFilter=closed")).tasks.items.find((t) => t.task.key === missingKey)?.state, "inactive");
  assert.deepEqual(await journal(a, 1, missingKey), missingJournal);
  assert.deepEqual(await journal(a, 3), afterChange);

  assert.deepEqual(await comparison(a, compare), pinnedComparison);
  assert.equal(await csv(), pinnedCsv);

  await assert.rejects(changeCustomerCommand(db, b, taskEdit, today), { status: 409 });
  await assert.rejects(journal(b, 1), { status: 404 });
  const bDesk = (await readCustomerCommand(db, b, query(), today) as { desk: CommandDesk }).desk;
  const bTask = bDesk.tasks.items.find((t) => t.task.key === key)!;
  await changeCustomerCommand(db, b, { ...taskEdit, requestId: randomUUID(), fingerprint: bTask.fingerprint, note: "Second workspace has its own history" }, today);
  assert.equal((await journal(b, 1)).decisions.items[0].note, "Second workspace has its own history");
  const bAgenda = await agenda(b);
  assert.equal(bAgenda.counts.returns, 1);
  assert.notEqual(bAgenda.scope.stamp, dated.scope.stamp);
  const uid = (file: string) => /UID:.+@meridian\.local/.exec(file.replaceAll("\r\n ", ""))?.[0];
  assert.notEqual(uid(await calendar(b, bAgenda.scope)), uid(reminders));
  await assert.rejects(calendar(a, bAgenda.scope), { status: 409 });
  assert.deepEqual(await journal(a, 1), snoozeJournal);
  await assert.rejects(journal(b, 2), { status: 404 });
  assert.match(await journalCsv(b, 1), /Second workspace has its own history/);
  assert.doesNotMatch(await journalCsv(b, 1), /Wait for the next bank observation/);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM meridian.command_events WHERE workspace_id=$1", [b.workspace.id])).rows[0].n, 1);
  assert.equal((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM meridian.command_events WHERE workspace_id=$1", [a.workspace.id])).rows[0].n, 5);
}

test("the customer decision desk pins evidence, journals decisions, and reopens only changed sources", { timeout: 35_000 }, async () => {
  const db = await embeddedDatabase(); try { await exercise(db, false); } finally { await db.close(); }
});
const url = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL isolates workspaces and serializes competing task decisions", { skip: !url, timeout: 35_000 }, async () => {
  const db = await postgresTestDatabase(url!); try { await exercise(db, true); } finally { await db.close(); }
});


test("migration 10 adds decision history without rewriting a v9 report, session, or pending invite", { timeout: 35_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "meridian-command-upgrade-"));
  let db: Database | undefined;
  try {
    const client = new PGlite(dir); await client.waitReady;
    db = {
      query: (sql, args) => client.query(sql, args), exec: (sql) => client.exec(sql), close: () => client.close(),
      transaction: (work) => client.transaction((tx) => work({ query: (sql, args) => tx.query(sql, args), exec: (sql) => tx.exec(sql) })),
    };
    for (const m of migrations.filter((m) => m.version <= 9)) await db.exec(m.sql);
    await db.exec("CREATE TABLE meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO meridian.schema_versions(version) SELECT generate_series(1,9);");
    const session = await registerAccount(db, { email: "before-command@example.invalid", name: "Prior release test", password });
    const identity = session.identity, pending = await issueCustomerInvite(db, { email: "pending-command@example.invalid", name: "New release test" });
    const { digest, baseVersion } = await previewLedger(db, identity, { files: sampleFiles });
    await commitLedger(db, identity, { files: sampleFiles, digest, baseVersion });
    const on = "2026-11-18", get = new URLSearchParams("version=1&days=14");
    const before = await readCustomerLedger(db, identity, get, on);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    assert.deepEqual((await db.query("SELECT version FROM meridian.schema_versions ORDER BY version")).rows, migrations.map(({ version }) => ({ version })));
    assert.deepEqual(await readSession(db, session.token), identity);
    assert.deepEqual(await readCustomerLedger(db, identity, get, on), before);
    const other = await redeemCustomerInvite(db, { email: "pending-command@example.invalid", code: pending.code, password });
    assert.notEqual(other.identity.workspace.id, identity.workspace.id);
    const { desk } = await readCustomerCommand(db, identity, new URLSearchParams(), on) as { desk: CommandDesk };
    const row = desk.tasks.items.find((t) => t.task.key === "recovery:ty:TY-1114-A")!;
    const operation = { action: "task", key: row.task.key, revision: row.revision, fingerprint: row.fingerprint, requestId: randomUUID(), status: "dismissed", until: null, note: "Documented timing difference" };
    const { saved } = await changeCustomerCommand(db, identity, operation, on);
    await db.close(); db = undefined;
    db = await embeddedDatabase(dir);
    const { desk: reopened } = await readCustomerCommand(db, identity, new URLSearchParams("taskFilter=closed"), on) as { desk: CommandDesk };
    assert.deepEqual(reopened.tasks.items.find((t) => t.task.key === row.task.key)?.last, saved);
    assert.equal((await changeCustomerCommand(db, identity, operation, on)).duplicate, true);
    assert.deepEqual(await readCustomerLedger(db, identity, get, on), before);
  } finally { try { await db?.close(); } finally { await rm(dir, { recursive: true, force: true }); } }
});

test("stock and supplier follow-ups require scoped, current plans and confirmed overdue units", { timeout: 35_000 }, async () => {
  const db = await embeddedDatabase();
  try {
    const { identity } = await registerAccount(db, { email: "command-ops@example.invalid", name: "Synthetic Operations", password });
    const day = (on: string) => readCustomerCommand(db, identity, new URLSearchParams(), on).then((r) => (r as { desk: CommandDesk }).desk);
    assert.equal((await day(sampleStockDate)).stock, "absent");
    const inventory = (await saveImport(db, identity, { kind: "inventory", name: "synthetic-stock.csv", csv: sampleStockCsv })).id;
    const input = { inventory, files: samplePlanFiles, settings: sampleSettings };
    const preview = await previewStockPlan(db, identity, input);
    const plan = (await saveStockPlan(db, identity, { ...input, digest: preview.digest })).plan.receipt.id;
    const saved = await day(sampleStockDate);
    assert.equal(saved.stock, "ready");
    assert.deepEqual(saved.tasks.items.find((t) => t.task.source.type === "stock")?.task.source, { type: "stock", plan, sku: "SKU-101" });
    const buy = await createPurchase(db, identity, { plan, skus: ["SKU-101"], supplier: "Synthetic Supplier", supplierCode: "SYN", note: "Confirm the funded boxes", requestId: randomUUID() }, sampleStockDate);
    const order = buy.order.seed.id, eta = "2026-11-22";
    await movePurchase(db, identity, { order, revision: 0, requestId: randomUUID(), movement: { kind: "confirm", date: sampleStockDate, eta, document: "SYN-ORDER", note: "Approved arrival date" } }, sampleStockDate);
    assert.equal((await day(eta)).purchaseCount, 0);
    const late = await day("2026-11-23");
    assert.equal(late.purchaseCount, 1);
    const task = late.tasks.items.find((t) => t.task.source.type === "purchase")?.task;
    assert.deepEqual(task?.source, { type: "purchase", sku: "SKU-101", order, revision: 1 });
    assert.equal(task?.due, eta); assert.equal(task?.impact, null);
    const lateAgenda = (await readCustomerCommand(db, identity, new URLSearchParams("agenda=1&filter=past"), "2026-11-23") as { agenda: AgendaView }).agenda;
    assert.deepEqual(lateAgenda.rows.items.map((row) => [row.dateKind, row.day]), [["stock", "2026-11-20"], ["purchase", eta]]);
    assert.equal(lateAgenda.counts.returns, 0);
    await movePurchase(db, identity, { order, revision: 1, requestId: randomUUID(), movement: { kind: "receive", sku: "SKU-101", units: 36, date: "2026-11-23", document: "SYN-RECEIPT", note: "All units received" } }, "2026-11-23");
    assert.equal((await day("2026-11-23")).purchaseCount, 0);
    const stale = await day("2027-01-18");
    assert.equal(stale.stock, "stale"); assert.equal(stale.tasks.items.some((t) => t.task.source.type === "stock"), false);
  } finally { await db.close(); }
});
