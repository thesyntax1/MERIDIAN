import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { readCsv } from "./csv";
import { buildTaskJournal, historyParams, taskHistoryCsv, taskHistoryPage } from "./command/history";
import { maxRevision, readTaskHistory } from "./command/input";
import { initialDesk, type Decision, type TaskEdit } from "./command/model";
import { commandDay, demoChange, demoCommand } from "./command/sample";

const key = "recovery:ty:TY-1114-A";
const task = demoCommand(initialDesk).tasks.items.find((item) => item.task.key === key)!.task;
const record = (revision: number, patch: Partial<Decision> = {}): Decision => ({
  task, revision, at: "2026-11-18T09:00:00.000Z", status: "done", until: null, note: `Saved decision ${revision}`, fingerprint: "a".repeat(64), ...patch,
});

test("task history requires one key and a positive saved revision with strictly isolated reading and CSV scopes", () => {
  const scope = { key, through: maxRevision };
  assert.deepEqual(readTaskHistory(historyParams(scope, 2)), { ...scope, page: 2, csv: false });
  assert.deepEqual(readTaskHistory(historyParams(scope, "csv")), { ...scope, page: 1, csv: true });
  for (const value of ["", "0", "-1", "001", "1.0", "1e0", "101"]) assert.throws(() => readTaskHistory(new URLSearchParams({ history: key, through: value })), { status: 400 });
  for (const query of ["", `history=${key}`, "history=bad%20key&through=1", ...["&workspace=foreign", "&page=0", "&through=2", "&format=csv&page=1", "&format=brief", "&product=SKU-T01", `&review=${key}`, `&compare=${key}`].map((q) => `history=${key}&through=1${q}`)]) {
    assert.throws(() => readTaskHistory(new URLSearchParams(query)), { status: 400 });
  }
});

test("a fixed journal prefix shows only saved revisions and compares basis across page boundaries", () => {
  const history = Array.from({ length: 8 }, (_, i) => record(i + 1));
  history[0] = record(1, { status: "snoozed", until: "2026-11-22" });
  history[1] = record(2, { task: { ...task, source: { type: "recovery", key, version: 2, to: commandDay } } });
  // A source version is not in itself a difference in task evidence. Here the seventh saved basis changes.
  history[6] = record(7, { status: "dismissed", fingerprint: "b".repeat(64), task: { ...task, source: { type: "recovery", key, version: 3, to: commandDay } } });
  const otherTask = { ...task, key: "recovery:ty:OTHER" };
  const scope = { key, through: 7 };
  const report = buildTaskJournal([record(9, { task: otherTask }), ...history.slice().reverse()], scope, "private");
  assert.deepEqual([report.title, report.subject, report.recordedStatus, report.basisChanges], [task.title, task.subject, "dismissed", 1]);
  const { decisions } = taskHistoryPage(report, 1);
  assert.deepEqual([decisions.count, decisions.pages, decisions.items.map((e) => e.revision)], [7, 2, [7, 6, 5, 4, 3, 2]]);
  assert.deepEqual([decisions.items[0].evidence, decisions.items[5].evidence], ["changed", "unchanged"]);
  assert.deepEqual(taskHistoryPage(report, 2).decisions.items.map((e) => [e.revision, e.status, e.until, e.evidence]), [[1, "snoozed", "2026-11-22", "first"]]);
  assert.deepEqual(report, buildTaskJournal(history.slice(0, 7), scope, "private"));
  assert.ok(!("fingerprint" in decisions.items[0]));
  assert.equal(history[0].revision, 1);
});

test("history rejects a missing cut or a corrupted gap rather than substituting another revision", () => {
  assert.throws(() => buildTaskJournal([], { key, through: 1 }, "private"), { status: 404 });
  assert.throws(() => buildTaskJournal([record(1)], { key, through: 2 }, "private"), { status: 404 });
  assert.throws(() => buildTaskJournal([record(1), record(3)], { key, through: 3 }, "private"), { status: 409 });
});

test("the full CSV has exact decision lineage and protects spreadsheet text", () => {
  const scope = { key, through: 2 };
  const source = { type: "recovery", key, version: 1, to: commandDay } as const;
  const note = '=Check, "then confirm"';
  const r = buildTaskJournal([record(1, { task: { ...task, source, subject: "+Seller label" }, note, status: "snoozed", until: commandDay }), record(2)], scope, "synthetic");
  const csv = taskHistoryCsv(r), [head, ...rows] = readCsv(csv);
  const asObject = (v: string[]) => Object.fromEntries(head.map((column, i) => [column, v[i]]));
  assert.ok(rows.every((row) => row.length === head.length));
  assert.equal(rows.length, 2);
  assert.deepEqual(asObject(rows[0]), {
    source_mode: "synthetic", rules: "MERIDIAN-TASK-HISTORY-1", task_key: key, through_revision: "2", revision: "1", recorded_at_utc: "2026-11-18T09:00:00.000Z", recorded_status: "snoozed",
    snooze_until_utc: commandDay, basis_since_previous_decision: "first", task_title: task.title, subject: "'+Seller label", confidence: "compared", source_type: "recovery",
    source_snapshot: JSON.stringify(source), decision_note: `'${note}`,
  });
  assert.equal(asObject(rows[1]).snooze_until_utc, "");
  assert.doesNotMatch(csv, /fingerprint|account_id|workspace_id|request_id|command_digest/);
});

test("synthetic decisions append only on explicit actions and the demo clock aligns with the task day", () => {
  const journal: Decision[] = [];
  const queries = { ...initialDesk, taskFilter: "closed" as const };
  const read = () => [...demoCommand(initialDesk, journal).tasks.items, ...demoCommand(queries, journal).tasks.items].filter((t) => t.task.key === key);
  for (let i = 0; i < 8; i++) {
    const items = read(); assert.equal(items.length, 1);
    const t = items[0]; assert.equal(t.revision, i);
    const edit: TaskEdit = { action: "task", key, revision: t.revision, fingerprint: t.fingerprint, status: t.state === "done" ? "open" : "done", until: null, note: `Synthetic decision ${i + 1}`, requestId: randomUUID() };
    journal.push(demoChange(edit, journal).saved);
  }
  assert.deepEqual(journal.map((e) => e.at.slice(0, 10)), Array(8).fill(commandDay));
  assert.equal(read()[0].revision, 8);
  assert.deepEqual(taskHistoryPage(buildTaskJournal(journal, { key, through: 7 }, "synthetic"), 2).decisions.items.map((e) => e.revision), [1]);
  assert.throws(() => demoChange({ action: "task", key, revision: maxRevision, fingerprint: read()[0].fingerprint, status: "done", until: null, note: "Beyond the journal limit", requestId: randomUUID() }, journal), /journal limit/);
});
