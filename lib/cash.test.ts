import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "./commerce";
import { readCsv } from "./csv";
import { buildCashCalendar, freshCalendar } from "./cash/calendar";
import { cashCsv } from "./cash/export";
import { forkSchedule, readCashSettings, readSchedule, scheduleHeader } from "./cash/input";
import { cashDelays, cashHorizons, cashRates, type ScheduleLine } from "./cash/model";
import { cashSampleDue, cashSampleFile, cashSampleSettings, sampleCalendar } from "./cash/sample";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import type { InputRow, LedgerEvent } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";

const ledger = readLedgerPackage(sampleFiles).rows;
const settings = cashSampleSettings;
const schedule = readSchedule(cashSampleFile).lines;
const row = (event: LedgerEvent): InputRow => ({ event, origin: { file: "fixture.csv", row: 2 } });
const make = (entries: ScheduleLine[], book = openBook(ledger), patch: Partial<typeof settings> = {}) => buildCashCalendar({ book, version: 1, settings: { ...settings, ...patch }, schedule: entries });
const at = (report: ReturnType<typeof make>, date: string) => report.calendar.find((d) => d.date === date)!;

test("cash sample matches hand-computed cents and pinpoints a stress-only breach", () => {
  const r = sampleCalendar();
  // Nov 21: 11,000 + 2,000; November 22 normal +4,000 -3,500, stressed only -3,500.
  assert.equal(at(r, "2026-11-22").baseBalance, 1_350_000);
  assert.equal(at(r, "2026-11-22").stressBalance, 950_000);
  // November 23: subtract 8,100 on both, and add 150 + 4 only in normal.
  assert.equal(at(r, cashSampleDue).baseBalance, 555_400);
  assert.equal(at(r, cashSampleDue).stressBalance, 140_000);
  assert.deepEqual(r.tracks.base, { closing: 430_400, minimum: 430_400, minDay: "2026-12-02", firstBelow: null, daysBelow: 0, gap: 0, expectedIn: 415_400 });
  assert.deepEqual(r.tracks.stress, { closing: 326_550, minimum: 140_000, minDay: cashSampleDue, firstBelow: cashSampleDue, daysBelow: 6, gap: 60_000, expectedIn: 311_550 });
  assert.equal(r.rows.find((x) => x.line.id === "BANK-03")?.state, "missing_statement");
  assert.equal(r.totals.out, 1_285_000);
});

test("affordable day and date-specific limit agree with recomputing each prospective basket date", () => {
  const r = sampleCalendar(), book = openBook(ledger), purchase = r.purchase!;
  assert.equal(r.paymentRoom?.base.limit, 1_040_400);
  assert.equal(r.paymentRoom?.stress.limit, 750_000);
  const days = r.calendar.map((d) => d.date);
  const expected = days.find((date) => buildCashCalendar({ book, version: 1, settings, schedule, purchase: { ...purchase, due: date } }).tracks.stress.gap === 0);
  assert.equal(expected, "2026-11-29");
  assert.equal(r.paymentRoom?.stress.firstFit, expected);
  const lowOpening = buildCashCalendar({ book, version: 1, settings: { ...settings, opening: 0 }, schedule, purchase });
  assert.deepEqual(lowOpening.paymentRoom?.stress, { limit: null, firstFit: null });
});

test("bank payments do not refill opening cash; future-in-version transfers cannot leak into a pinned cut", () => {
  const transfer = row({ kind: "transfer", id: "NEXT-C", date: "2026-11-19", channel: "Trendyol", batchId: "TY-1117-C", amount: 15000 });
  const book = openBook([...ledger, transfer]);
  const r = make(schedule, book);
  assert.equal(r.ledger.futureBankRows, 1);
  assert.equal(r.ledger.latestBank, "2026-11-18");
  assert.equal(r.rows.find((d) => d.line.id === "BANK-01")?.evidence?.bank, null);
  assert.equal(at(r, "2026-11-19").baseBalance, settings.opening);
  assert.equal(freshCalendar(r, 1, null), false);
  const next = make(schedule, book, { asOf: "2026-11-19" });
  assert.equal(next.rows.find((d) => d.line.id === "BANK-01")?.state, "fully_received");
  assert.equal(next.tracks.base.closing, r.tracks.base.closing - 15_000);
});

test("payouts require exact channel, positive statement, nonnegative bank and budget across installments", () => {
  const payout = schedule.find((l) => l.id === "BANK-02")!;
  assert.equal(payout.kind, "payout");
  if (payout.kind !== "payout") throw new Error("sample payout required");
  const r = make([{ ...payout, amount: 399 }, { ...payout, id: "split", due: "2027-01-15", amount: 2 }, { ...payout, id: "other-channel", channel: "Hepsiburada" }]);
  assert.equal(r.rows.find((d) => d.line.id === "BANK-02")?.state, "exceeds_balance");
  assert.equal(r.rows.find((d) => d.line.id === "split")?.state, "exceeds_balance");
  assert.equal(r.rows.find((d) => d.line.id === "other-channel")?.state, "unknown_batch");
  assert.equal(r.exposure.unscheduled, 15_400);
  const matched = make([{ ...payout, amount: 300 }, { ...payout, id: "split", due: "2027-01-15", amount: 100 }]);
  assert.equal(matched.rows.find((d) => d.line.id === "split")?.state, "outside");
  assert.equal(matched.tracks.base.expectedIn, 300);
  assert.equal(matched.exposure.unscheduled, 15_000);
  const c = schedule.find((l) => l.id === "BANK-01")!;
  const zero = row({ kind: "transfer", id: "OTHER-C", date: "2026-11-18", channel: "Trendyol", batchId: "TY-1117-C", amount: 0 });
  assert.equal(make([c], openBook([...ledger, zero])).rows[0].evidence?.bank, 0);
  const neg = { ...zero, event: { ...zero.event, amount: -1 } as LedgerEvent };
  assert.equal(make([c], openBook([...ledger, neg])).rows[0].state, "negative_bank");
});

test("past open obligations move to day one; expired collections and beyond-window delays stay out", () => {
  const expense = schedule.find((l) => l.id === "BILL-01")!;
  const receipt = schedule.find((l) => l.id === "AR-02")!;
  const book = openBook([]);
  const r = make([{ ...expense, due: settings.asOf }, { ...receipt, due: "2026-11-16" }, { ...receipt, id: "LATE", due: "2026-12-01", amount: 9 }], book, { horizon: 14 });
  assert.equal(r.rows.find((d) => d.line.id === receipt.id)?.state, "past_due");
  assert.equal(r.rows.find((d) => d.line.id === expense.id)?.state, "overdue_payment");
  assert.equal(r.calendar[0].out, 350_000);
  assert.equal(r.rows.find((d) => d.line.id === "LATE")?.stress?.inHorizon, false);
  assert.equal(r.tracks.stress.expectedIn, 0);
  assert.equal(r.tracks.base.expectedIn, 9);
});

test("integer conservation and stress never exceeding normal hold over all offered assumptions", () => {
  for (const horizon of cashHorizons) for (const delay of cashDelays) for (const rate of cashRates) {
    const r = sampleCalendar({ ...settings, horizon, delay, rate });
    let base = settings.opening, stress = settings.opening;
    for (const d of r.calendar) {
      base += d.committed + d.baseExpected - d.out;
      stress += d.committed + d.stressExpected - d.out;
      assert.equal(d.baseBalance, base); assert.equal(d.stressBalance, stress);
      assert(d.stressBalance <= d.baseBalance && Number.isSafeInteger(d.baseBalance));
    }
    if (rate === 100 && delay === 0) assert.deepEqual(r.tracks.stress, r.tracks.base);
  }
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.throws(() => readCashSettings({ ...settings, asOf: "2099-12-25" }), /2099 sonunu/);
  assert.throws(() => readCashSettings({ ...settings, opening: 1.25 }), /bakiyesi/);
  assert.throws(() => readCashSettings({ ...settings, floor: -1 }), /tamponu/);
});

test("schedule validates exact money, display text, duplicate identifiers and closed date vocabulary", () => {
  const head = scheduleHeader.join(",");
  const read = (s: string) => readSchedule({ name: "schedule.csv", csv: `${head}\n${s}\n` });
  assert.throws(() => read("X,2026-02-30,payment,1.00,committed,,,Gider"), /21|geçerli|Geçerli/);
  assert.throws(() => read("X,2026-11-19,payment,1.001,committed,,,Gider"), /ondalık/);
  assert.throws(() => read("X,2026-11-19,payout,1.00,committed,Trendyol,TY-1117-C,Alacak"), /expected/);
  assert.throws(() => read("X,2026-11-19,payment,1.00,committed,Trendyol,,Gider"), /boş/);
  assert.throws(() => read("X,2026-11-19,payment,1.00,committed,,,Gider\nX,2026-11-20,payment,2.00,committed,,,Gider"), /tekil/);
  const r = make(read('X,2026-11-19,payment,1.00,committed,,,"=SUM(1,2)"').lines);
  const [head1, first] = readCsv(cashCsv(r, "evidence"));
  assert.equal(first[head1.indexOf("label")], "'=SUM(1,2)");
  assert.equal(first[head1.indexOf("base_signed_try")], "-1.00");
  assert.equal(first[head1.indexOf("bank_try")], "");
});


test("forking a saved schedule keeps the original normalized movements, not its generated basket", () => {
  const file = forkSchedule(sampleCalendar());
  assert(file);
  assert.equal(readSchedule(file).lines.length, 7);
  const canonical = (lines: ScheduleLine[]) => lines.map(({ record: _record, ...line }) => line);
  assert.deepEqual(canonical(readSchedule(file).lines), canonical(schedule));
});
