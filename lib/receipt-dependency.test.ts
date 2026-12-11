import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCashCalendar } from "./cash/calendar";
import { readSchedule } from "./cash/input";
import { cashDelays, cashRates, type CashSettings, type ScheduleLine } from "./cash/model";
import { cashSampleSettings } from "./cash/sample";
import { compareReceiptDependency, rankReceiptDependencies, receiptBufferStatus, receiptCandidates, receiptDependencyCsv, receiptDependencyRules, receiptTracks } from "./command/receipt-dependency";
import { quickSchedule } from "./command/runway";
import { exampleRunwaySchedule } from "./command/runway-example";
import { addDays } from "./commerce";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { maxAmountCents } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";

const { asOf } = cashSampleSettings, date = (offset: number) => addDays(asOf, offset);
const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 }))), empty = openBook([]);
const sample = readSchedule(quickSchedule(exampleRunwaySchedule)).lines;
const wholesale = "AR-02";
const sampleReport = (settings = cashSampleSettings) => buildCashCalendar({ book, version: 1, settings, schedule: sample });
const expected = (id: string, amount: number, offset: number, label = id): ScheduleLine => ({ id, kind: "receipt", confidence: "expected", due: date(offset), amount, label, record: 2 });
const payment = (amount: number, offset: number): ScheduleLine => ({ id: "P", kind: "payment", confidence: "committed", due: date(offset), amount, label: "Payment", record: 3 });
function tiny(settings: Partial<CashSettings>, schedule: ScheduleLine[]) {
  return buildCashCalendar({ book: empty, version: 0, settings: { asOf, opening: 20, floor: 10, horizon: 14, delay: 0, rate: 75, ...settings }, schedule });
}

function replacing(lines: ScheduleLine[], id: string, amount: number) {
  return lines.flatMap((item) => item.id !== id ? [item] : amount ? [{ ...item, amount }] : []);
}

test("omission changes only the scheduled credit in each track and separates the original breach from the first affected day", () => {
  const report = sampleReport(), original = structuredClone(report);
  const result = compareReceiptDependency(report, asOf, wholesale);
  const omitted = buildCashCalendar({ book, version: 1, settings: report.settings, schedule: replacing(sample, wholesale, 0) });
  assert.deepEqual(result.calendar, omitted.calendar);
  for (const t of receiptTracks) assert.deepEqual(result.tracks[t].without, omitted.tracks[t]);
  const { base, stress } = result.tracks;
  assert.deepEqual([base.removed, base.flow.date, base.firstAffected, base.without.minimum, base.addedGap], [400000, date(4), date(5), 30400, 169600]);
  assert.deepEqual([stress.removed, stress.flow.date, stress.firstAffected, stress.without.minimum, stress.addedGap], [300000, date(11), date(11), 26550, 113450]);
  assert.deepEqual([stress.original.firstBelow, stress.without.firstBelow, stress.original.daysBelow, stress.without.daysBelow], [date(5), date(5), 6, 26]);
  assert.deepEqual(base.need, { status: "within_plan", amount: 169600, day: date(14) });
  assert.deepEqual(stress.need, { status: "before_receipt", amount: null, day: date(5) });
  assert.equal(result.minimum, null);
  assert.equal(report.rows.find(({ line }) => line.id === "BANK-03")?.state, "missing_statement");
  assert.deepEqual(report, original);
});

test("the smallest same-date nominal receipt uses the exact inverse of the stress floor in kuruş", () => {
  const settings = { ...cashSampleSettings, floor: 100000 }, report = sampleReport(settings);
  const result = compareReceiptDependency(report, asOf, wholesale);
  assert.deepEqual(result.tracks.base.need, { status: "within_plan", amount: 69600, day: date(14) });
  assert.deepEqual(result.tracks.stress.need, { status: "within_plan", amount: 97934, day: date(14) });
  assert.equal(result.minimum, 97934);
  const at = (amount: number) => buildCashCalendar({ book, version: 1, settings, schedule: replacing(sample, wholesale, amount) });
  assert.equal(at(97934).tracks.stress.minimum, settings.floor);
  assert.equal(at(97933).tracks.stress.gap, 1);
  assert.equal(at(97934).tracks.base.gap, 0);
  const unnecessary = compareReceiptDependency(report, asOf, "BANK-01");
  assert.equal(unnecessary.minimum, 0);
  assert.deepEqual(unnecessary.tracks.stress.need, { status: "not_needed", amount: 0, day: null });

  const ceiling = maxAmountCents, high = tiny({ opening: ceiling, floor: ceiling }, [expected("R", ceiling, 1), payment(Math.floor(ceiling * 75 / 100), 1)]);
  assert.equal(compareReceiptDependency(high, asOf, "R").minimum, ceiling);
});

test("minimum agrees with a brute-force search including exact equality, delays, haircuts and a later low", () => {
  for (const delay of cashDelays) for (const rate of cashRates) for (const { opening, payable } of [{ opening: 10, payable: 1 }, { opening: 9, payable: 1 }, { opening: 13, payable: 3 }, { opening: 16, payable: 7 }, { opening: 16, payable: 12 }]) {
    const settings = { opening, delay, rate }, amount = 9;
    const schedule = [expected("R", amount, 2), { ...expected("C", 4, 1), confidence: "committed" } as ScheduleLine, payment(3, 8), { ...payment(payable, 14), id: "LATE" }];
    const result = compareReceiptDependency(tiny(settings, schedule), asOf, "R");
    const balances = Array.from({ length: amount + 1 }, (_, n) => tiny(settings, replacing(schedule, "R", n)).tracks);
    for (const t of receiptTracks) {
      const index = balances.findIndex((tracks) => !tracks[t].gap);
      assert.equal(result.tracks[t].need.amount, index < 0 ? null : index, `${t} opening=${opening} last bill=${payable}, rate=${rate}, delay=${delay}`);
    }
    const joint = balances.findIndex(({ base, stress }) => !base.gap && !stress.gap);
    assert.equal(result.minimum, joint < 0 ? null : joint);
  }
});

test("an opening breach, a credit that never counts and insufficient scheduled cash all explain why a trial cannot meet the buffer", () => {
  const r = expected("R", 1, 2);
  const cases: [Partial<CashSettings>, ScheduleLine[], string, string][] = [
    [{ opening: 9 }, [r, { id: "C", kind: "receipt", confidence: "committed", amount: 9, due: date(1), label: "Confirmed", record: 4 }], "opening_below", asOf],
    [{ rate: 0 }, [r, payment(11, 2)], "not_counted", date(2)],
    [{ rate: 75 }, [r, payment(11, 2)], "not_counted", date(2)],
    [{ rate: 100, delay: 14 }, [r, payment(11, 2)], "not_counted", date(2)],
    [{ rate: 100 }, [r, payment(12, 2)], "above_plan", date(2)],
    [{ rate: 100, delay: 3 }, [r, payment(11, 2)], "before_receipt", date(2)],
  ];
  for (const [settings, schedule, status, day] of cases) {
    const report = tiny(settings, schedule), result = compareReceiptDependency(report, asOf, "R");
    assert.equal(result.minimum, null);
    assert.deepEqual(result.tracks.stress.need, { status, amount: null, day });
    if (status === "opening_below") assert.equal(result.tracks.stress.without.daysBelow, 0);
    if (status === "not_counted") {
      assert.deepEqual(result.tracks.stress.without, report.tracks.stress);
      assert.equal(result.tracks.stress.firstAffected, null);
    }
  }
  const at = compareReceiptDependency(tiny({ rate: 100 }, [r, payment(11, 2)]), asOf, "R");
  assert.equal(at.minimum, 1);
  const same = compareReceiptDependency(tiny({ rate: 0, delay: 21 }, [r, payment(10, 2)]), asOf, "R");
  assert.equal(same.minimum, 0);
  assert.equal(same.tracks.stress.without.minimum, 10);
});

test("only included upcoming expected receipts are eligible; a payout trial never reallocates statement evidence or a linked payment", () => {
  const before = sampleReport(), bank = before.rows.find(({ line }) => line.id === "BANK-01")!;
  assert.equal(bank.state, "included");
  const over = { ...bank.line, id: "OVER", amount: bank.evidence!.eligible! } as ScheduleLine;
  const report = buildCashCalendar({ book, version: 1, settings: cashSampleSettings, schedule: [
    ...sample, over, expected("PAST", 1, 0), expected("ELAPSED", 1, 1), expected("TODAY", 1, 2), expected("LAST", 1, 30), expected("AFTER", 1, 31),
  ], purchase: { id: "BASKET", due: date(5), revision: "stock", stockDate: asOf, cost: 100, skuCount: 1 } });
  assert.deepEqual(receiptCandidates(report, date(2)).map(({ line }) => line.id), ["TODAY", wholesale, "BANK-02", "LAST"]);
  assert.deepEqual(receiptCandidates(report, date(-1)), []);
  assert.deepEqual(receiptCandidates(report, date(31)), []);
  for (const id of ["AR-01", "BILL-01", "PAST", "ELAPSED", "AFTER", "BANK-01", "BANK-03", "OVER", "purchase:BASKET", "missing"])
    assert.throws(() => compareReceiptDependency(report, date(2), id), /already included/);
  const r = compareReceiptDependency(report, date(2), "BANK-02");
  assert.equal(r.candidate.evidence?.eligible, 400);
  assert.deepEqual([r.tracks.base.removed, r.tracks.stress.removed], [400, 300]);
  assert.equal(report.rows.find(({ line }) => line.id === "OVER")?.state, "exceeds_balance");
  assert.equal(r.calendar.find(({ date: day }) => day === date(5))?.out, 810100);
  assert.equal(r.calendar.reduce((sum, day) => sum + day.committed, 0), report.totals.committed);
  assert.equal(r.tracks.base.without.expectedIn, report.tracks.base.expectedIn - 400);
  assert.equal(r.tracks.stress.without.expectedIn, report.tracks.stress.expectedIn - 300);
  assert.equal(compareReceiptDependency(report, date(2), "LAST").tracks.stress.removed, 0);

  const installments = buildCashCalendar({ book, version: 1, settings: cashSampleSettings, schedule: [
    ...sample.filter((item) => item.id !== "BANK-01"), { ...bank.line, amount: 10_000 } as ScheduleLine, { ...bank.line, id: "PART-2", amount: 5_000 } as ScheduleLine,
  ] });
  const partial = compareReceiptDependency(installments, date(2), "BANK-01");
  assert.deepEqual(partial.candidate.evidence, bank.evidence);
  assert.equal(installments.rows.find(({ line }) => line.id === "PART-2")?.state, "included");
  assert.equal(partial.calendar.find((d) => d.date === date(5))?.baseExpected, 5_400);
  assert.equal(partial.calendar.find((d) => d.date === date(12))?.stressExpected, 4_050);
});

test("independent ranking prefers larger modeled buffer impacts and uses a stable date and ID tie break", () => {
  const report = tiny({ rate: 100 }, [expected("B", 2, 1), expected("C", 2, 2), expected("A", 2, 1), expected("D", 5, 3), payment(21, 4)]);
  const candidates = receiptCandidates(report, asOf).reverse();
  const ranked = rankReceiptDependencies(report, candidates);
  assert.deepEqual(ranked.map(({ line, addedGap, addedDays }) => [line.id, addedGap, addedDays]), [["D", 5, 11], ["A", 2, 11], ["B", 2, 11], ["C", 2, 11]]);

  // The deepest breach and day count can stay fixed while another already-breached date gets worse.
  const other = tiny({ opening: 0, rate: 100 }, [expected("R", 3, 2), payment(1, 1)]);
  const trial = compareReceiptDependency(other, asOf, "R");
  assert.equal(trial.tracks.base.addedGap, 0);
  assert.equal(trial.tracks.base.addedDays, 0);
  assert.equal(trial.tracks.base.firstAffected, date(2));
  assert.equal(receiptBufferStatus(10, 2, -1), "wider_gap");
  assert.equal(receiptBufferStatus(10, 10, 9), "new_breach");
  assert.equal(receiptBufferStatus(10, 9, 9), "unchanged_breach");
  assert.equal(receiptBufferStatus(10, 10, 10), "meets_buffer");
});

test("CSV records both tracks, opening and every close, marks changed breaches and uses safe receipt text", () => {
  const report = tiny({ rate: 50 }, [expected("R", 9, 2, '=FORMULA("private, review")'), payment(13, 2)]);
  const result = compareReceiptDependency(report, asOf, "R"), csv = receiptDependencyCsv(report, result, "private", "plan-1");
  assert.ok(csv.startsWith("\uFEFF"));
  const [head, ...records] = readCsv(csv);
  assert.ok(records.every((r) => r.length === head.length));
  const rows = records.map((record) => Object.fromEntries(head.map((key, i) => [key, record[i]])));
  assert.ok(rows.every((r) => r.source_mode === "private" && r.trial_rules === receiptDependencyRules && r.saved_plan === "plan-1" && r.receipt_label === "'=FORMULA(\"private, review\")"));
  const both = rows.find((r) => r.track === "both");
  assert.equal(both?.minimum_required_try, "0.06");
  assert.equal(both?.without_receipt, "");
  const days = rows.filter((r) => r.section === "day");
  assert.equal(days.length, 2 * (report.settings.horizon + 1));
  const first = days.find((r) => r.track === "stress" && r.date === date(2));
  assert.deepEqual([first?.original_plan, first?.without_receipt, first?.without_minus_original, first?.status], ["0.11", "0.07", "-0.04", "new_breach"]);
  assert.ok(days.some((r) => r.track === "base" && r.status === "opening" && r.date === asOf));
  assert.ok(days.some((r) => r.track === "stress" && r.date === report.through));
  const unfixed = sampleReport(), omitted = compareReceiptDependency(unfixed, asOf, wholesale);
  assert.match(receiptDependencyCsv(unfixed, omitted, "synthetic"), /minimum_scheduled_receipt,TRY,,,,not_within_plan,\r\n/);
  const zero = tiny({}, [expected("R", 1, 2)]);
  assert.match(receiptDependencyCsv(zero, compareReceiptDependency(zero, asOf, "R"), "private-preview"), /minimum_scheduled_receipt,TRY,,,,not_needed,0\.00\r\n/);
});
