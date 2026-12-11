import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCashCalendar } from "./cash/calendar";
import { cashCsv } from "./cash/export";
import { readSchedule } from "./cash/input";
import { cashSampleSettings } from "./cash/sample";
import { openBook } from "./ledger/book";
import { quickSchedule, runwayCsvContents, runwayInput, runwayMoney, runwayRisk, runwaySettings, runwaySignals, runwayStatus, runwaySummary } from "./command/runway";
import { exampleRunwayFields, exampleRunwaySchedule, sampleRunwayTransport } from "./command/runway-example";
import { initialDesk } from "./command/model";
import { demoCommand } from "./command/sample";

const today = cashSampleSettings.asOf;
const exampleInput = { settings: cashSampleSettings, version: 1, file: quickSchedule(exampleRunwaySchedule) };
const signal = new AbortController().signal;

test("cash runway reconciles a dated sample, excludes a missing statement, and tracks only explicitly saved plans", async () => {
  const transport = sampleRunwayTransport();
  const a = await transport.preview(exampleInput, signal);
  const { report } = a, { base, stress } = report.tracks;
  const d = report.calendar.find((day) => day.date === "2026-11-23")!;
  assert.deepEqual([d.out, d.baseExpected, d.baseBalance, d.stressBalance], [810000, 15400, 555400, 140000]);
  assert.equal(base.firstBelow, null); assert.equal(stress.firstBelow, "2026-11-23"); assert.equal(stress.gap, 60000);
  assert.equal(report.rows.find((r) => r.line.id === "BANK-03")?.state, "missing_statement");
  assert.equal(report.rows.find((r) => r.line.id === "BANK-01")?.evidence?.bank, null);
  assert.equal(transport.focused(), null);
  assert.equal((await transport.read(null, signal)).history.length, 0);
  const saved = (await transport.save(exampleInput, a.digest, signal)).calendar;
  assert.equal(transport.focused(), null);
  assert.equal((await transport.save(exampleInput, a.digest, signal)).duplicate, true);
  assert.equal((await transport.track(saved.receipt.id, 0, signal)).revision, 1);
  const dsk = demoCommand(initialDesk, [], transport.focused());
  assert.deepEqual(dsk.runway, { status: "current", firstBelow: "2026-11-23" });
  const source = dsk.tasks.items.find((r) => r.task.key === "cash:runway:buffer")?.task;
  assert.deepEqual(source?.source, { type: "runway", scenario: saved.receipt.id, day: "2026-11-23", evidence: false });
  assert.equal(source?.impact, 60000);
  assert.ok(dsk.tasks.items.find((t) => t.task.key === "cash:runway:evidence"));
  await transport.track(null, 1, signal); assert.equal(transport.focused(), null);
  assert.equal((await transport.read(saved.receipt.id, signal)).selected?.digest, a.digest);
});

test("opening balance and schedule amounts stay exact, and blanks, future opening dates and repeated IDs are refused", () => {
  assert.equal(runwayMoney("-0,05", "Opening", true), -5);
  assert.equal(runwayMoney("999999999.99", "Opening", true), 99999999999);
  assert.throws(() => runwayMoney("0.001", "Opening", true), /two decimal places/);
  assert.throws(() => runwayMoney(" ", "Opening", true), /is missing/);
  assert.throws(() => runwaySettings({ ...exampleRunwayFields, asOf: "2026-11-19" }, today), /not in the future/);
  assert.throws(() => runwaySettings({ ...exampleRunwayFields, floor: "-1" }, today), /nonnegative/);
  assert.deepEqual(runwaySettings(exampleRunwayFields, today), cashSampleSettings);
  assert.throws(() => runwayInput({ ...exampleInput, version: "1" }, today), { status: 400 });
  assert.throws(() => quickSchedule([exampleRunwaySchedule[0], exampleRunwaySchedule[0]]), /repeated reference/);
  assert.throws(() => quickSchedule([{ ...exampleRunwaySchedule[0], due: "2026-02-30" }]), /due date/);
  assert.throws(() => quickSchedule([{ ...exampleRunwaySchedule[3], batch: "" }]), /payout reference/);
});

test("show the earliest breach, retain the selected track and never count overdue receipts twice", () => {
  const schedule = readSchedule(quickSchedule([
    { id: "LATE-R", label: 'Past "receipt"', kind: "committed", amount: "999", due: "2026-11-18", channel: "Trendyol", batch: "" },
    { id: "LATE-P", label: "=Not a formula in an export", kind: "payment", amount: "40", due: "2026-11-18", channel: "Trendyol", batch: "" },
    { id: "EXPECT", label: "Expected", kind: "expected", amount: "75", due: "2026-11-19", channel: "Trendyol", batch: "" },
    { id: "OPEN", label: "Other payment", kind: "payment", amount: "115", due: "2026-11-20", channel: "Trendyol", batch: "" },
  ])).lines;
  const settings = { ...cashSampleSettings, opening: 10000, floor: 7000 };
  const report = buildCashCalendar({ book: openBook([]), version: 0, settings, schedule });
  assert.equal(report.rows.find((r) => r.line.id === "LATE-R")?.base, null);
  assert.equal(report.totals.overduePayments, 1);
  assert.deepEqual([report.calendar[0].baseBalance, report.calendar[0].stressBalance], [13500, 6000]);
  assert.deepEqual([report.tracks.base.firstBelow, report.tracks.stress.firstBelow, runwayRisk(report)], ["2026-11-20", "2026-11-19", "stress"]);
  const csv = runwayCsvContents(cashCsv(report, "evidence"), "private-preview");
  assert.match(csv, /^\uFEFFsource_mode,rules/); assert.match(csv, /\r\nprivate-preview,CASH-CALENDAR-1/);
  assert.match(csv, /'=Not a formula in an export/);
});

test("stale openings, later bank records and changed bases never keep a modeled gap active", async () => {
  const transport = sampleRunwayTransport(), draft = await transport.preview(exampleInput, signal);
  const { calendar } = await transport.save(exampleInput, draft.digest, signal);
  assert.equal(runwayStatus(calendar.report, 1, null, "2026-11-21"), "current");
  assert.equal(runwayStatus(calendar.report, 1, null, "2026-11-22"), "old_opening");
  assert.equal(runwayStatus(calendar.report, 1, null, "2027-01-01"), "expired");
  assert.equal(runwayStatus(calendar.report, 2, null, today), "new_ledger");
  assert.equal(runwayStatus({ ...calendar.report, ledger: { ...calendar.report.ledger, futureBankRows: 3 } }, 1, null, today), "later_bank");
  const stale = runwaySummary(calendar, 2, null, today);
  assert.deepEqual(stale, { status: "new_ledger", firstBelow: null });
  const tasks = runwaySignals(calendar, stale);
  assert.deepEqual(tasks.map((s) => [s.task.key, s.task.impact, s.task.due]), [["cash:runway:refresh", null, null]]);
  const replacement = { ...exampleInput, settings: { ...cashSampleSettings, opening: cashSampleSettings.opening + 10_000 } };
  const nextPreview = await transport.preview(replacement, signal);
  const next = (await transport.save(replacement, nextPreview.digest, signal)).calendar;
  assert.notDeepEqual(runwaySignals(next, runwaySummary(next, 2, null, today))[0].material, tasks[0].material, "a replacement plan has its own refresh evidence");
});
