import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { addDays } from "./commerce";
import { agendaCalendar, agendaDefault, agendaPage, agendaPageSize, agendaParams, buildAgenda, type AgendaDays, type AgendaFilter } from "./command/agenda";
import { fingerprint, makeDeskModel, mergeTasks } from "./command/daily";
import { readAgenda } from "./command/input";
import { initialDesk, type Decision, type Signal, type TaskSource } from "./command/model";
import { commandDay, demoAgenda, demoChange, demoCommand } from "./command/sample";
import { openBook } from "./ledger/book";

const today = "2026-11-18", at = `${today}T13:12:05.180Z`, namespace = "workspace-internal-a";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const source: TaskSource = { type: "recovery", key: "recovery:ty:SECRET-BATCH", version: 2, to: today };
const stock: TaskSource = { type: "stock", sku: "SECRET-STOCK", plan: "secret-stock-plan" };
const purchase: TaskSource = { type: "purchase", sku: "SECRET-STOCK", order: "secret-order", revision: 2 };
const runway: TaskSource = { type: "runway", scenario: "secret-scenario", day: today, evidence: false };
const context = { today, head: 2, namespace, mode: "private" as const };
const model = makeDeskModel(openBook([]), 2, today, "absent", 0, []);
const task = (key: string, offset: number | null, basis: TaskSource = source): Signal => ({ task: { key, title: "Sensitive task title", subject: "Sensitive workspace reference",
  due: offset === null ? null : addDays(today, offset), why: "Sensitive evidence", next: "Sensitive follow-up step", confidence: basis.type === "runway" || basis.type === "stock" ? "model" : "recorded", source: basis, impact: 12345, urgency: 1 }, material: [key, offset, "input"] });
const saved = (s: Signal, status: Decision["status"], until: string | null, revision = 1): Decision => ({ ...fingerprint(s, digest), status, until, revision, at, note: "Do not put this note in the calendar" });
const returnOn = (s: Signal, days: number, revision = 1) => saved(s, "snoozed", addDays(today, days), revision);
const merge = (candidates: Signal[], tails: Decision[] = [], on = today) => mergeTasks({ ...model, today: on, candidates }, tails, "balanced", digest);
const pick = (filter: AgendaFilter = "all", page = 1, stamp: string | null = null) => ({ page, filter, stamp });
const unfolded = (ics: string) => ics.replaceAll("\r\n ", "").split("\r\n");

test("agenda dates are the effective queue, with one row per task and distinct recorded, modeled and snoozed dates", () => {
  const late = task("purchase:open:A", -4, purchase), cash = task("cash:runway:buffer", 0, runway), risk = task("stock:plan:C", 7, stock);
  const sameDay = task("stock:plan:A", 7, stock), boundary = task("stock:plan:END", 14, stock), later = task("stock:plan:LATER", 15, stock);
  const deferred = task(source.key, null), dueAndSnoozed = task("purchase:open:SNOOZED", -2, purchase);
  const laterSnooze = task("recovery:ty:LATER", null), expired = task("recovery:ty:EXPIRED", null), missing = task("recovery:ty:UNDATED", null);
  const changed = task("stock:plan:CHANGED", 5, stock), closed = task("stock:plan:DONE", 1, stock), dismissed = task("stock:plan:DISMISSED", 1, stock);
  const removed = task("recovery:ty:INACTIVE", null);
  const active = [risk, boundary, missing, late, cash, deferred, expired, closed, dueAndSnoozed, later, laterSnooze, changed, dismissed, sameDay];
  const decisions = [returnOn(deferred, 3), returnOn(dueAndSnoozed, 8), returnOn(laterSnooze, 30), returnOn(expired, 0),
    returnOn({ ...changed, material: ["former source"] }, 11), saved(closed, "done", null), saved(dismissed, "dismissed", null), returnOn(removed, 4)];
  const combined = merge(active, decisions), original = structuredClone(combined);
  const agenda = buildAgenda(combined, context, 14, digest), first = agendaPage(agenda, pick());
  assert.deepEqual(first.counts, { past: 1, today: 1, future: 6, returns: 2, later: 2, undated: 2 });
  assert.equal(first.through, "2026-12-02");
  assert.deepEqual(first.rows.items.map(({ key, dateKind }) => [key, dateKind]), [[late.task.key, "purchase"], [cash.task.key, "runway"],
    [deferred.task.key, "snooze"], [changed.task.key, "stock"], [sameDay.task.key, "stock"], [risk.task.key, "stock"], [dueAndSnoozed.task.key, "snooze"], [boundary.task.key, "stock"]]);
  assert.equal(first.rows.items.find((row) => row.key === changed.task.key)?.changed, true);
  assert.deepEqual(first.rows.items.find((row) => row.key === dueAndSnoozed.task.key)?.underlying, { day: addDays(today, -2), dateKind: "purchase" });
  for (const [filter, expected] of [["past", 1], ["today", 1], ["returns", 2], ["future", 6]] as const) {
    const view = agendaPage(agenda, pick(filter, 1, first.scope.stamp));
    assert.equal(view.rows.count, expected); assert.deepEqual(view.counts, first.counts); assert.deepEqual(view.scope, first.scope);
  }
  const stamp = buildAgenda([...combined].reverse(), context, 14, digest).meta.scope.stamp;
  assert.equal(stamp, first.scope.stamp);
  assert.deepEqual(combined, original);
  assert.doesNotMatch(JSON.stringify(first), /fingerprint|Do not put this note|workspace-internal/);
});

test("the calendar takes every effective snooze in range, not page/filter rows, and contains no task details or identifiers", () => {
  const active = Array.from({ length: 19 }, (_, n) => task(`recovery:ty:SECRET-${n + 10}`, null));
  const end = active.at(-1)!;
  const datedSource = task("cash:runway:buffer", 1, runway);
  const decisions = active.map((s, i) => returnOn(s, s === end ? 43 : 2 + i)); // Dec 31 included in the 90-day range.
  const queue = merge([...active, datedSource], decisions);
  const a = buildAgenda(queue, context, 90, digest), page = agendaPage(a, pick("returns", 2, a.meta.scope.stamp));
  assert.equal(page.rows.items.length, agendaPageSize);
  assert.equal(page.rows.count, 19); assert.equal(page.rows.pages, 3);
  assert.equal(agendaPage(a, pick("returns", 1000, a.meta.scope.stamp)).rows.items.length, 3);
  const ics = agendaCalendar(a, a.meta.scope.stamp, digest), lines = unfolded(ics);
  assert.equal(lines.filter((line) => line === "BEGIN:VEVENT").length, 19);
  assert.equal(lines.filter((line) => line === "SUMMARY:Meridian follow-up").length, 19);
  assert.ok(lines.includes("DTSTART;VALUE=DATE:20261231")); assert.ok(lines.includes("DTEND;VALUE=DATE:20270101"));
  assert.ok(lines.includes("DTSTAMP:20261118T131205Z")); assert.ok(lines.includes("TRANSP:TRANSPARENT")); assert.ok(lines.includes("CLASS:PRIVATE"));
  assert.ok(!lines.includes(`DTSTART;VALUE=DATE:${addDays(today, 1).replaceAll("-", "")}`), "cash projection is not a calendar reminder");
  assert.equal(new Set(lines.filter((l) => /^UID:[a-f0-9]{64}@meridian\.local$/.test(l))).size, 19);
  assert.doesNotMatch(ics, /SECRET|Sensitive|12345|private-workspace|workspace-internal|DTSTART:|ATTENDEE|ALARM|URL|mailto|Do not put/);
  assert.equal(ics.replaceAll("\r\n", "").includes("\n"), false);
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
});

test("a changed snooze, UTC day, workspace, horizon or ledger invalidates the old page and calendar, without changing stable event identity", () => {
  const a = task(source.key, null), prior = returnOn(a, 2), next = returnOn(a, 3, 2);
  const make = (decision = prior, scope = context, days: AgendaDays = 14) => buildAgenda(merge([a], [decision], scope.today), scope, days, digest);
  const first = make(), stamp = first.meta.scope.stamp;
  const download = (data: typeof first, expected = data.meta.scope.stamp) => agendaCalendar(data, expected, digest);
  for (const shifted of [make(next), make(prior, { ...context, today: addDays(today, 1) }), make(prior, { ...context, head: 3 }),
    make(prior, { ...context, namespace: "workspace-internal-b" }), make(prior, context, 7), make(saved(a, "done", null))]) {
    assert.throws(() => agendaPage(shifted, pick("all", 1, stamp)), { status: 409 });
    assert.throws(() => download(shifted, stamp), { status: 409 });
  }
  const original = download(first), revised = download(make(next)), foreign = download(make(prior, { ...context, namespace: "workspace-internal-b" }));
  const uid = (ics: string) => unfolded(ics).find((s) => s.startsWith("UID:"));
  assert.equal(uid(original), uid(revised)); assert.notEqual(uid(original), uid(foreign));
  assert.match(revised, /SEQUENCE:2\r\nDTSTART;VALUE=DATE:20261121/);
  assert.equal(download(make(prior, context, 7)), original);
  const expired = make(prior, { ...context, today: prior.until! });
  assert.equal(expired.meta.counts.returns, 0);
  assert.throws(() => download(expired), { status: 400 });
});

test("agenda selector accepts only the range, a filter, and a checked page or an unfiltered calendar from the same scope", () => {
  const stamp = "a".repeat(64), get = (q: string) => readAgenda(new URLSearchParams(q));
  assert.deepEqual(get("agenda=1"), { format: "json", days: agendaDefault, filter: "all", page: 1, stamp: null });
  assert.deepEqual(get(`agenda=1&days=90&filter=returns&stamp=${stamp}&page=2`), { format: "json", days: 90, filter: "returns", page: 2, stamp });
  assert.deepEqual(readAgenda(agendaParams({ days: 7, stamp }, "ics")), { format: "ics", days: 7, stamp });
  assert.deepEqual(readAgenda(agendaParams({ days: 30, stamp, page: 2, filter: "future" })), { format: "json", days: 30, page: 2, filter: "future", stamp });
  for (const q of ["", "agenda=false", "agenda=1&agenda=1", "agenda=1&days=2", "agenda=1&days=07", "agenda=1&filter=source",
    "agenda=1&days=7&days=30", "agenda=1&page=2", "agenda=1&stamp=", "agenda=1&stamp=short", "agenda=1&stamp=abc&format=ics",
    `agenda=1&stamp=${stamp}&page=1&format=ics`, `agenda=1&stamp=${stamp}&format=ics&filter=all`, `agenda=1&stamp=${stamp}&page=-1`,
    "agenda=1&format=csv", "agenda=1&format=ics", "agenda=1&workspace=foreign", "agenda=1&demo=1", "agenda=1&history=recovery:ty:ABC", "agenda=1&taskFilter=closed"]) assert.throws(() => get(q), { status: 400 }, q);
});

test("synthetic agenda uses the same live snooze state and leaves the saved decisions intact", async () => {
  const signal = new AbortController().signal, initial = demoCommand(initialDesk);
  const pay = initial.tasks.items.find((row) => row.task.key === "recovery:ty:TY-1114-A")!;
  let journal: Decision[] = [];
  const api = demoAgenda(() => journal, () => null);
  const open = (days: AgendaDays = 14) => api.read({ days, ...pick() }, signal);
  const first = await open();
  assert.equal(first.mode, "synthetic"); assert.equal(first.counts.returns, 0); assert.equal(first.rows.items[0].dateKind, "stock");
  const change = { action: "task", key: pay.task.key, fingerprint: pay.fingerprint, note: "Review when the statement is available", requestId: randomUUID() } as const;
  const deferred = demoChange({ ...change, revision: 0, status: "snoozed", until: addDays(commandDay, 10) }, journal).saved;
  journal = [deferred];
  const after = await open();
  assert.equal(after.counts.returns, 1); assert.equal((await open(7)).counts.later, 1);
  const ics = await api.calendar(after.scope, signal);
  assert.match(ics, /SUMMARY:Synthetic Meridian follow-up/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261128/);
  assert.deepEqual(journal, [deferred]);
  journal = [...journal, demoChange({ ...change, revision: 1, status: "open", until: null, requestId: randomUUID() }, journal).saved];
  await assert.rejects(api.calendar(after.scope, signal), { status: 409 });
  assert.deepEqual((await open()).counts, first.counts);
  const stop = new AbortController(); stop.abort();
  await assert.rejects(api.read({ days: 14, ...pick() }, stop.signal), { name: "AbortError" });
});
