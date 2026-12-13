import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { CashPreview } from "../lib/cash/model";
import type { AgendaView } from "../lib/command/agenda";
import { exampleRunwaySchedule } from "../lib/command/runway-example";
import { loadRunwayComparison, runwayComparisonCsv } from "../lib/command/runway-comparison";
import { quickSchedule, type RunwaySaved } from "../lib/command/runway";
import type { CommandDesk } from "../lib/command/model";
import { cashSampleSettings } from "../lib/cash/sample";
import { sampleFiles } from "../lib/ledger/sample";
import type { LedgerFile } from "../lib/ledger/model";
import { registerAccount, type SessionIdentity } from "./auth";
import { cashFocus } from "./cash";
import { readCustomerCommand, changeCustomerCommand } from "./command";
import { changeCustomerRunway, readCustomerRunway } from "./customer-runway";
import { embeddedDatabase, type Database } from "./database";
import { postgresTestDatabase } from "./postgres-test-database";
import { commitLedger, previewLedger } from "./ledger/store";

const today = cashSampleSettings.asOf;
const q = (raw = "") => new URLSearchParams(raw);
async function exercise(db: Database, native = false) {
  const newSpace = async () => (await registerAccount(db, { email: `runway-${randomUUID()}@example.invalid`, password: "runway-testing-only-password", name: "Runway Synthetic" })).identity;
  const a = await newSpace(), b = await newSpace();
  const change = (raw: Record<string, unknown>, on = today) => changeCustomerRunway(db, a, raw, on);
  const read = (id = "") => readCustomerRunway(db, a, q(id ? `scenario=${id}` : ""), today);
  const desk = async (qs = "", on = today) => (await readCustomerCommand(db, a, q(qs), on) as { desk: CommandDesk }).desk;
  const importInto = async (owner: SessionIdentity, files: LedgerFile[]) => {
    const state = await previewLedger(db, owner, { files });
    return commitLedger(db, owner, { files, baseVersion: state.baseVersion, digest: state.digest });
  };
  assert.deepEqual(await read(), { today, ledgerVersion: 0, inventory: null, focus: { id: null, revision: 0 }, history: [], selected: null });
  await importInto(a, sampleFiles);
  const body = { action: "preview", consent: true, version: 1, settings: cashSampleSettings, file: quickSchedule(exampleRunwaySchedule) };
  await assert.rejects(change({ ...body, consent: false }), { status: 400 });
  await assert.rejects(change({ ...body, workspace: b.workspace.id }), { status: 400 });
  await assert.rejects(change({ ...body, settings: { ...body.settings, asOf: "2026-11-19" } }), { status: 400 });
  await assert.rejects(change({ ...body, file: { name: "test.csv", csv: "invalid,header\n" } }), { status: 422 });
  const preview = (await change(body) as { preview: CashPreview }).preview;
  assert.equal(preview.report.tracks.stress.gap, 60000);
  assert.equal((await read()).history.length, 0);
  const write = { ...body, action: "save", approve: true, digest: preview.digest };
  await assert.rejects(change({ ...write, approve: false }), { status: 400 });
  await assert.rejects(change({ ...write, settings: { ...body.settings, opening: 1_150_000 } }), { status: 409 });
  const { calendar: saved } = await change(write) as RunwaySaved;
  const id = saved.receipt.id;
  assert.equal((await change(write) as RunwaySaved).duplicate, true);
  assert.equal((await read()).focus.id, null);
  assert.equal((await desk()).runway, null);
  await assert.rejects(readCustomerRunway(db, b, q(`scenario=${id}`), today), { status: 404 });
  await assert.rejects(readCustomerRunway(db, a, q(`scenario=${id}&scenario=${id}`), today), { status: 400 });
  await assert.rejects(changeCustomerRunway(db, b, { action: "track", scenario: id, revision: 0 }, today), { status: 404 });
  await assert.rejects(change({ action: "track", scenario: id, revision: 0 }, "2026-11-22"), { status: 409 });
  await change({ action: "track", scenario: id, revision: 0 });
  assert.deepEqual(await cashFocus(db, a), { id, revision: 1 });
  const watched = await desk(), risk = watched.tasks.items.find((row) => row.task.key === "cash:runway:buffer")!;
  assert.equal(risk.task.impact, 60000);
  assert.deepEqual(risk.task.source, { type: "runway", scenario: id, day: "2026-11-23", evidence: false });
  const dateRows = (async (on: string) => (await readCustomerCommand(db, a, q("agenda=1"), on) as { agenda: AgendaView }).agenda.rows.items);
  assert.deepEqual((await dateRows(today)).map(({ dateKind, day, source }) => ({ dateKind, day, source })),
    [{ dateKind: "runway", day: "2026-11-23", source: risk.task.source }]);
  assert.equal((await dateRows("2026-11-22")).some((row) => row.dateKind === "runway"), false);
  assert.equal((await desk("", "2026-11-22")).tasks.items.find((row) => row.task.key === "cash:runway:refresh")?.task.impact, null);
  await changeCustomerCommand(db, a, { action: "task", key: risk.task.key, revision: risk.revision, fingerprint: risk.fingerprint, until: null, status: "done", note: "Verified the timing with two source documents", requestId: randomUUID() }, today);
  assert.equal((await desk("taskFilter=closed")).tasks.items.find((row) => row.task.key === risk.task.key)?.state, "done");
  const clone = async (amount: number) => {
    const next = { ...body, settings: { ...body.settings, opening: body.settings.opening + amount } };
    const { preview } = await change(next) as { preview: CashPreview };
    return (await change({ ...next, action: "save", approve: true, digest: preview.digest }) as RunwaySaved).calendar.receipt.id;
  };
  const newId = await clone(20_000), other = native ? await clone(30_000) : null;
  const compare = (identity: SessionIdentity) => loadRunwayComparison((scenario) => readCustomerRunway(db, identity, q(`scenario=${scenario}`), today),
    id, newId, new AbortController().signal);
  const comparison = await compare(a), fixedCsv = runwayComparisonCsv(comparison, "private");
  assert.deepEqual(comparison.baseline, saved);
  assert.equal(comparison.alternative.receipt.id, newId);
  assert.equal(comparison.bridge?.stress[0].alternative.close, saved.report.settings.opening + 20_000);
  assert.equal(comparison.rows.length, 0);
  await assert.rejects(compare(b), { status: 404 });
  assert.deepEqual(await cashFocus(db, a), { id, revision: 1 });
  const watch = (id: string) => change({ action: "track", scenario: id, revision: 1 });
  if (other) {
    const results = await Promise.allSettled([watch(newId), watch(other)]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(results.filter((r) => r.status === "rejected" && r.reason.status === 409).length, 1);
  } else await watch(newId);
  assert.ok((await desk()).tasks.items.find((row) => row.task.key === risk.task.key)?.changed);
  // A later ledger head never changes the frozen report, but retires its live cash-risk task.
  await importInto(a, [{ kind: "transfer", name: "new-bank.csv", csv: "event_id,date,channel,batch_id,amount\nNEXT-BK,2026-11-18,Trendyol,TY-1117-C,150.00\n" }]);
  assert.equal((await desk()).runway?.status, "new_ledger");
  assert.equal((await desk()).tasks.items.some((r) => r.task.key === "cash:runway:buffer"), false);
  assert.deepEqual((await read(id)).selected, saved);
  assert.equal(runwayComparisonCsv(await compare(a), "private"), fixedCsv);
  await assert.rejects(change({ action: "track", scenario: id, revision: 2 }), { status: 409 });
  const fresh = (await change({ ...body, version: 2 }) as { preview: CashPreview }).preview;
  assert.equal(fresh.report.rows.find((r) => r.line.id === "BANK-01")?.state, "fully_received");
  await change({ action: "track", scenario: null, revision: 2 });
  assert.equal((await desk()).runway, null);
  assert.equal((await read()).history.length, native ? 3 : 2);
  assert.deepEqual(await cashFocus(db, b), { id: null, revision: 0 });
}

test("approved cash forecasts, separate tracking, frozen evidence and changed-basis tasks use the existing tenant journal", { timeout: 35_000 }, async () => {
  const db = await embeddedDatabase(); try { await exercise(db); } finally { await db.close(); }
});
const url = process.env.MERIDIAN_TEST_DATABASE_URL;
test("native PostgreSQL serializes conflicting cash-plan tracking and denies foreign reads and writes", { skip: !url, timeout: 35_000 }, async () => {
  const db = await postgresTestDatabase(url!); try { await exercise(db, true); } finally { await db.close(); }
});
