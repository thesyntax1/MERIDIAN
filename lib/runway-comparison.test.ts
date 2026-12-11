import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCashCalendar } from "./cash/calendar";
import { readSchedule } from "./cash/input";
import { maxScheduleRows, type CashReport, type CashSettings, type PurchaseBasis, type SavedCalendar, type ScheduleLine } from "./cash/model";
import { cashSampleSettings } from "./cash/sample";
import { addDays } from "./commerce";
import { compareSavedRunways, comparisonTracks, loadRunwayComparison, runwayComparisonBasis, runwayComparisonCsv, runwayComparisonOutcomes, runwayOutcomeDelta } from "./command/runway-comparison";
import { quickSchedule } from "./command/runway";
import { exampleRunwayComparison, exampleRunwaySchedule, sampleRunwayTransport } from "./command/runway-example";
import { readCsv } from "./csv";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";

const settings = cashSampleSettings, asOf = settings.asOf, due = "2026-11-23", later = "2026-11-29";
const book = openBook(readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 })));
const schedule = readSchedule(quickSchedule(exampleRunwaySchedule)).lines;
const build = (config: CashSettings = settings, rows: ScheduleLine[] = schedule, purchase: PurchaseBasis | null = null) =>
  buildCashCalendar({ book, version: 1, settings: config, schedule: rows, purchase });
function saved(id: string, report = build()): SavedCalendar {
  const digest = "0".repeat(64);
  return { report, digest, receipt: { id, digest, createdAt: `${report.settings.asOf}T12:00:00.000Z`, asOf: report.settings.asOf,
    through: report.through, version: report.ledger.version, baseMin: report.tracks.base.minimum, stressMin: report.tracks.stress.minimum } };
}
const deferred = schedule.map((line) => line.id === "STOCK-01" ? { ...line, due: later } : line);
const parse = (csv: string) => readCsv(csv, { maxBytes: 4_000_000 });

test("frozen cash plans explain the modeled date shift and the exact stress risk without claiming a change in ending cash", async () => {
  const a = saved("a"), b = saved("b", build(settings, deferred)), original = structuredClone([a, b]);
  const cmp = compareSavedRunways(a, b), day = cmp.bridge?.stress.find((d) => d.date === due)!;
  assert.deepEqual(cmp.mismatches, []);
  assert.deepEqual(cmp.counts, { added: 0, changed: 1, removed: 0 });
  assert.deepEqual(cmp.rows.map((r) => [r.id, r.differences]), [["STOCK-01", ["schedule", "treatment"]]]);
  const risk = runwayComparisonOutcomes(cmp, "stress");
  const both = (...keys: string[]) => keys.map((k) => { const v = risk.find((m) => m.key === k)!; return [v.baseline, v.alternative]; });
  assert.deepEqual(both("minimum", "firstBelow", "daysBelow", "gap"), [[140000, 326550], [due, null], [6, 0], [60000, 0]]);
  assert.deepEqual(day.baseline, { opening: 1100000, committed: 200000, expected: 0, payments: -1160000, close: 140000 });
  assert.deepEqual(day.alternative, { ...day.baseline, payments: -350000, close: 950000 });
  for (const track of comparisonTracks) {
    assert.equal(cmp.bridge?.[track].at(-1)?.alternative.close, cmp.bridge?.[track].at(-1)?.baseline.close);
    assert.equal(cmp.bridge?.[track].at(-1)?.alternative.payments, cmp.bridge?.[track].at(-1)?.baseline.payments);
  }
  assert.deepEqual([a, b], original);
  const synthetic = await exampleRunwayComparison(new AbortController().signal);
  assert.deepEqual(synthetic.bridge, cmp.bridge);
  assert.equal(synthetic.baseline.receipt.id, "sample-1");
  assert.equal(synthetic.alternative.receipt.id, "sample-2");
});

test("the opening point and dated flows reconcile to each track, and a changed buffer is never subtracted", () => {
  const a = saved("baseline", build({ ...settings, opening: -50_000 }));
  const b = saved("alternative", build({ ...settings, opening: 110_000, floor: 110_000, delay: 21, rate: 50 }, [...deferred, {
    id: "AR-LATE", kind: "receipt", confidence: "expected", due: addDays(asOf, 29), amount: 12_345, label: "Late receipt", record: 10,
  }]));
  const cmp = compareSavedRunways(a, b);
  for (const track of comparisonTracks) {
    const path = cmp.bridge![track];
    assert.deepEqual(path[0], { date: asOf, baseline: { opening: -50000, close: -50000, payments: 0, committed: 0, expected: 0 },
      alternative: { opening: 110000, close: 110000, payments: 0, committed: 0, expected: 0 } });
    assert.deepEqual(path.slice(1).map((p) => p.date), a.report.calendar.map((d) => d.date));
    for (const { baseline: x, alternative: y } of path) {
      assert.equal(y.close - x.close, y.opening - x.opening + (y.committed - x.committed) + (y.expected - x.expected) + (y.payments - x.payments));
    }
    assert.equal(path.at(-1)!.alternative.close, b.report.tracks[track].closing);
    assert.equal(path.at(-1)!.baseline.expected, a.report.tracks[track].expectedIn);
    assert.equal(path.at(-1)!.alternative.expected, b.report.tracks[track].expectedIn);
  }
  assert.deepEqual(runwayComparisonBasis(cmp).filter((m) => ["opening", "floor", "delay", "rate"].includes(m.key)).map((m) => [m.key, m.baseline, m.alternative]),
    [["opening", -50000, 110000], ["floor", 200000, 110000], ["delay", 7, 21], ["rate", 75, 50]]);
  assert.equal(runwayOutcomeDelta(cmp, "minimum"), true);
  for (const key of ["gap", "daysBelow"]) assert.equal(runwayOutcomeDelta(cmp, key), false);
  const csv = parse(runwayComparisonCsv(cmp, "private"));
  const gap = csv.find((r) => r[4] === "outcome" && r[5] === "base" && r[7] === "gap")!;
  assert.deepEqual(gap.slice(8), ["TRY", "9196.00", "6696.00", "", "different_buffers"]);
  const late = cmp.rows.find((r) => r.id === "AR-LATE")!;
  assert.equal(late.alternative?.row.stress?.inHorizon, false);
});

test("different date windows, ledger versions and unsupported rules leave side-by-side outcomes but no misleading deltas", () => {
  const a = saved("baseline");
  const cases = [
    { report: build({ ...settings, asOf: addDays(asOf, -1) }), problems: ["window"] },
    { report: build({ ...settings, horizon: 60 }), problems: ["window"] },
    { report: { ...a.report, ledger: { ...a.report.ledger, version: 2 } }, problems: ["ledger"] },
    { report: { ...a.report, rules: "CASH-CALENDAR-7" as CashReport["rules"] }, problems: ["rules"] },
    { report: { ...a.report, calendar: a.report.calendar.slice(1) }, problems: ["window"] },
  ];
  for (const { report, problems } of cases) {
    const cmp = compareSavedRunways(a, saved("alt", report));
    assert.deepEqual(cmp.mismatches, problems); assert.equal(cmp.bridge, null);
    const rows = parse(runwayComparisonCsv(cmp, "private"));
    assert.equal(rows.find((r) => r[7] === "delta_basis")?.[12], problems.join("|"));
    assert.equal(rows.some((r) => r[4] === "bridge"), false);
    assert.ok(rows.filter((r) => r[4] === "outcome").every((r) => r[9] && !r[11] || r[7] === "firstBelow" && !r[11]));
  }
  const corrupt = structuredClone(a.report);
  corrupt.calendar[0].stressBalance += 1;
  assert.throws(() => compareSavedRunways(a, saved("alt", corrupt)), { status: 409 });
  assert.throws(() => compareSavedRunways(a, saved("baseline")), /different saved plans/);
});

test("schedule differences keep added, removed, changed, excluded and linked-stock entries separate from row order and CSV names", () => {
  const stock: PurchaseBasis = { id: "stock-uuid", cost: 25005, stockDate: asOf, due, revision: "revision", skuCount: 2 };
  const a = saved("baseline", build(settings, schedule, stock));
  const b = saved("alt", build(settings, [
    ...schedule.filter((l) => l.id !== "BILL-01").map((l, i) => ({ ...l, record: i + 17,
      label: l.id === "BANK-03" ? '=Not an observation "quoted"' : l.label })),
    { id: "NEW", kind: "payment", confidence: "committed", amount: 12345, due, label: "New payment", record: 41 },
  ], { ...stock, due: later }));
  b.report.file = { name: '=new, "names".csv', count: 8, sha256: "unused" };
  const cmp = compareSavedRunways(a, b);
  assert.deepEqual(cmp.counts, { added: 1, changed: 2, removed: 1 });
  assert.deepEqual(cmp.rows.map((r) => [r.id, r.type, r.differences]), [
    ["BANK-03", "changed", ["label"]], ["BILL-01", "removed", []], ["NEW", "added", []], ["purchase:stock-uuid", "changed", ["schedule", "treatment"]],
  ]);
  assert.equal(cmp.rows[0].alternative?.row.state, "missing_statement");
  assert.equal(cmp.rows[0].alternative?.row.base, null);
  assert.equal(cmp.rows.at(-1)?.alternative?.file, null);
  const csv = runwayComparisonCsv(cmp, "private");
  assert.match(csv, /^\uFEFFsource_mode/);
  assert.equal(csv.replaceAll("\r\n", "").includes("\n"), false);
  const rows = parse(csv);
  assert.ok(rows.every((r) => r.length === rows[0].length));
  const textCell = rows.find((r) => r[4] === "schedule" && r[6] === "BANK-03")?.[10]!;
  assert.ok(textCell.startsWith("{"));
  assert.equal(JSON.parse(textCell).row.line.label, '=Not an observation "quoted"');
  assert.equal(JSON.parse(textCell).file, b.report.file.name);
  assert.equal(rows.some((r) => r.includes(a.digest)), false);
  assert.equal(runwayComparisonCsv(compareSavedRunways(b, a), "private") === csv, false);
});

test("a recorded zero is a change from missing bank evidence even with the same model flows", () => {
  const a = saved("baseline"), extended = openBook([...book.rows, ...readLedgerPackage([{ kind: "transfer", name: "zero.csv",
    csv: `event_id,date,channel,batch_id,amount\nZERO-1,${asOf},Trendyol,TY-1117-C,0.00\n` }]).rows.map((row) => ({ ...row, version: 2 }))]);
  const b = saved("alt", buildCashCalendar({ book: extended, version: 2, settings, schedule }));
  const cmp = compareSavedRunways(a, b);
  assert.deepEqual(cmp.rows.map((r) => [r.id, r.differences]), [["BANK-01", ["payout_evidence"]]]);
  const [row] = cmp.rows;
  assert.equal(row.baseline?.row.evidence?.bank, null);
  assert.equal(row.alternative?.row.evidence?.bank, 0);
  assert.deepEqual(a.report.calendar, b.report.calendar);
  assert.deepEqual(cmp.mismatches, ["ledger"]);
});

test("the complete export includes all bounded schedule changes and every bridge date, not just visible pages", () => {
  const lines = (prefix: string) => Array.from({ length: maxScheduleRows }, (_, i): ScheduleLine => ({ id: `${prefix}-${String(i).padStart(4, "0")}`,
    kind: "payment", confidence: "committed", due, amount: 10000, label: "Small payment", record: i + 2 }));
  const long = { ...settings, horizon: 60 } as const;
  const cmp = compareSavedRunways(saved("baseline", build(long, lines("A"))), saved("alt", build(long, lines("B"))));
  const csv = parse(runwayComparisonCsv(cmp, "synthetic"));
  assert.equal(csv.filter((r) => r[4] === "schedule").length, 2 * maxScheduleRows);
  assert.equal(csv.filter((r) => r[4] === "bridge").length, 2 * 61 * 5);
  assert.deepEqual(csv.filter((r) => r[4] === "schedule").at(-1)?.slice(0, 7), ["synthetic", cmp.rules, "baseline", "alt", "schedule", "", "B-1199"]);
});

test("snapshot loading pins both explicit IDs, rejects same/absent/mismatched plans and honors cancellation", async () => {
  const signal = new AbortController().signal, demo = sampleRunwayTransport();
  const count = (await demo.read(null, signal)).history.length;
  await exampleRunwayComparison(signal);
  assert.equal((await demo.read(null, signal)).history.length, count);
  async function put(items: typeof exampleRunwaySchedule) {
    const input = { settings, version: 1, file: quickSchedule(items) };
    const { digest } = await demo.preview(input, signal);
    return (await demo.save(input, digest, signal)).calendar.receipt.id;
  }
  const a = await put(exampleRunwaySchedule), b = await put(exampleRunwaySchedule.map((line) => line.id === "STOCK-01" ? { ...line, due: later } : line));
  await demo.track(a, 0, signal);
  const before = await demo.read(null, signal), calls: (string | null)[] = [];
  const read = (id: string | null, arg: AbortSignal) => { calls.push(id); assert.equal(arg, signal); return demo.read(id, arg); };
  const compared = await loadRunwayComparison(read, a, b, signal);
  assert.deepEqual(calls, [a, b]);
  assert.deepEqual(await demo.read(null, signal), before);
  assert.equal(compared.alternative.receipt.id, b);
  await assert.rejects(loadRunwayComparison(read, a, a, signal), { status: 400 });
  assert.deepEqual(calls, [a, b]);
  await assert.rejects(loadRunwayComparison(demo.read, a, "not-saved", signal), { status: 404 });
  await assert.rejects(loadRunwayComparison((_, s) => demo.read(a, s), a, b, signal), { status: 404 });
  await assert.rejects(loadRunwayComparison(async (_, s) => ({ ...await demo.read(a, s), selected: null }), a, b, signal), { status: 404 });
  const stop = new AbortController();
  await assert.rejects(loadRunwayComparison((id, s) => { stop.abort(); return demo.read(id, s); }, a, b, stop.signal), { name: "AbortError" });
  await assert.rejects(loadRunwayComparison(read, a, b, stop.signal), { name: "AbortError" });
});
