import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCashCalendar } from "./cash/calendar";
import { readSchedule, scheduleFileFromLines } from "./cash/input";
import type { CashSettings, ScheduleLine } from "./cash/model";
import { cashSampleSettings } from "./cash/sample";
import { comparePaymentTiming, movablePayments, paymentTimingSchedule } from "./command/payment-timing";
import { quickSchedule } from "./command/runway";
import { exampleRunwaySchedule } from "./command/runway-example";
import { addDays } from "./commerce";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";

const asOf = cashSampleSettings.asOf;
const due = "2026-11-23";
const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
const empty = openBook([]);
const schedule = readSchedule(quickSchedule(exampleRunwaySchedule)).lines;
const build = (settings = cashSampleSettings, items = schedule) => buildCashCalendar({ book, version: 1, settings, schedule: items });

const laterDate = "2026-11-29";
const stockMove = { id: "STOCK-01", to: laterDate };

test("timing trial closes the synthetic stress gap on the earliest feasible date without dropping the payment or excluded evidence", () => {
  const report = build(), frozen = structuredClone(report);
  const early = comparePaymentTiming(report, asOf, { ...stockMove, to: "2026-11-24" });
  const trial = comparePaymentTiming(report, asOf, stockMove);
  assert.equal(early.firstWithinBuffer, laterDate);
  assert.deepEqual([report.tracks.stress.gap, early.tracks.stress.gap, trial.tracks.stress.gap], [60000, 60000, 0]);
  assert.deepEqual([report.tracks.stress.daysBelow, early.tracks.stress.daysBelow, trial.tracks.stress.daysBelow], [6, 5, 0]);
  assert.equal(trial.firstWithinBuffer, laterDate);
  assert.equal(trial.calendar.find((day) => day.date === due)?.stressBalance, 950000);
  assert.equal(trial.calendar.find((day) => day.date === laterDate)?.out, 810000);
  assert.deepEqual([trial.tracks.base.minimum, trial.tracks.stress.minimum, trial.tracks.stress.firstBelow], [430400, 326550, null]);
  for (const track of ["base", "stress"] as const) {
    assert.equal(trial.tracks[track].closing, report.tracks[track].closing);
    assert.equal(trial.tracks[track].expectedIn, report.tracks[track].expectedIn);
  }
  assert.equal(trial.calendar.reduce((sum, d) => sum + d.out, 0), report.totals.out);
  assert.equal(report.rows.find((row) => row.line.id === "BANK-03")?.state, "missing_statement");
  assert.deepEqual(report, frozen);
});

test("date comparison agrees with rebuilding the whole calendar for each later day under different stress settings", () => {
  const cases: CashSettings[] = [cashSampleSettings, { ...cashSampleSettings, horizon: 14, delay: 3, rate: 50 },
    { ...cashSampleSettings, horizon: 60, delay: 21, rate: 0 }, { ...cashSampleSettings, delay: 0, rate: 100, floor: 430400 }];
  for (const settings of cases) {
    const report = build(settings);
    const matches: string[] = [], claims = new Set<string | null>();
    for (const { date: to } of report.calendar.filter((d) => d.date > due)) {
      const rebuilt = build(settings, schedule.map((line) => line.id === stockMove.id ? { ...line, due: to } : line));
      const result = comparePaymentTiming(report, asOf, { ...stockMove, to });
      assert.deepEqual(result.calendar, rebuilt.calendar);
      assert.deepEqual(result.tracks, rebuilt.tracks);
      if (!rebuilt.tracks.base.gap && !rebuilt.tracks.stress.gap) matches.push(to);
      claims.add(result.firstWithinBuffer);
    }
    assert.deepEqual([...claims], [matches[0] ?? null]);
  }
});

test("opportunity stays inside the horizon and excludes overdue, already dated-in-the-past, stock-linked and incoming rows", () => {
  const payment: ScheduleLine = { kind: "payment", id: "TEST-PAY", due, confidence: "committed", amount: 88888, label: "Planned test payment", record: 2 };
  const report = buildCashCalendar({ book, version: 1, settings: cashSampleSettings, schedule: [...schedule,
    { ...payment, id: "OVERDUE", due: asOf }, { ...payment, id: "PAST", due: addDays(asOf, 1) }, { ...payment, id: "LAST", due: addDays(asOf, 30) },
    { ...payment, id: "OUTSIDE", due: addDays(asOf, 31) }], purchase: { id: "basket", cost: 100, stockDate: asOf, due, revision: "one", skuCount: 1 } });
  const today = "2026-11-20";
  assert.deepEqual(movablePayments(report, today).map((line) => line.id), ["BILL-01", "STOCK-01", "BILL-02"]);
  for (const id of ["OVERDUE", "PAST", "LAST", "OUTSIDE", "AR-01", "BANK-01", "purchase:basket", "missing"]) {
    assert.throws(() => comparePaymentTiming(report, today, { id, to: laterDate }), /upcoming scheduled payment/);
  }
  for (const to of [due, "2026-11-22", "2026-12-19", "2026-11-31", ""])
    assert.throws(() => comparePaymentTiming(report, today, { ...stockMove, to }), /later date inside/);
  const linkedTrial = comparePaymentTiming(report, today, stockMove);
  assert.equal(linkedTrial.calendar.find((day) => day.date === due)?.out, 100);
  assert.throws(() => paymentTimingSchedule(report, today, stockMove), /linked stock payment/);
});

test("a below-buffer opening or an end-of-window shortfall cannot disappear by advancing through candidate dates; an exact buffer qualifies", () => {
  const settings: CashSettings = { ...cashSampleSettings, opening: 100000, floor: 50000, horizon: 14, delay: 3, rate: 100 };
  const receipt: ScheduleLine = { id: "R", due: "2026-11-19", kind: "receipt", confidence: "expected", amount: 30000, label: "Receipt", record: 2 };
  const planned: ScheduleLine = { id: "P", due: "2026-11-20", kind: "payment", confidence: "committed", amount: 70000, label: "Payment", record: 3 };
  const other: ScheduleLine = { ...planned, id: "O", due: "2026-11-28", amount: 10000, record: 4 };
  const report = (opening: number, amount: number) => buildCashCalendar({ book: empty, version: 0, settings: { ...settings, opening }, schedule: [receipt, planned, { ...other, amount }] });
  const move = { id: "P", to: "2026-11-22" };
  const onBuffer = comparePaymentTiming(report(settings.opening, 10000), asOf, move);
  assert.equal(onBuffer.tracks.stress.minimum, 50000);
  assert.equal(onBuffer.firstWithinBuffer, move.to);
  const pennyShort = comparePaymentTiming(report(settings.opening, 10001), asOf, move);
  assert.equal(pennyShort.tracks.stress.firstBelow, other.due);
  assert.equal(pennyShort.tracks.stress.gap, 1);
  assert.equal(pennyShort.firstWithinBuffer, null);
  const shortOpeningReport = buildCashCalendar({ book: empty, version: 0, settings: { ...settings, opening: 49999 },
    schedule: [{ ...receipt, confidence: "committed" }, { ...planned, amount: 1 }, other] });
  const openingShort = comparePaymentTiming(shortOpeningReport, asOf, move);
  assert.ok(openingShort.calendar.every((day) => day.stressBalance >= settings.floor));
  assert.equal(openingShort.tracks.stress.firstBelow, asOf);
  assert.equal(openingShort.firstWithinBuffer, null);
});

test("a CSV-sized draft copy changes one due date and round-trips every amount, kind, label and payout reference", () => {
  const items = [...schedule, ...Array.from({ length: 25 }, (_, i): ScheduleLine => ({ id: `F${i}`, due: laterDate, kind: "receipt", confidence: "committed", label: 'UTF-8, "Sözleşme"', amount: 1 + i, record: 10 + i }))];
  const report = build(cashSampleSettings, items);
  const lines = paymentTimingSchedule(report, asOf, stockMove);
  const parsed = readSchedule(scheduleFileFromLines(lines)).lines;
  // Records are renumbered in the derived file, but the normalized schedule is otherwise identical.
  const content = (rows: ScheduleLine[]) => rows.map(({ record: _record, ...line }) => line).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(content(parsed), content(items.map((line) => line.id === stockMove.id ? { ...line, due: laterDate } : line)));
  assert.deepEqual(build(cashSampleSettings, parsed).calendar, comparePaymentTiming(report, asOf, stockMove).calendar);
});
