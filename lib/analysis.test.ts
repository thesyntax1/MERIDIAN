import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "./commerce";
import { readCsv } from "./csv";
import { analysisHref, analysisMode, analysisOptions, analysisParams, type AnalysisTool } from "./analysis/query";
import { readAnalysisSample } from "./analysis/sample";

const scope = { version: 2, from: "2026-11-12", to: "2026-11-18", channel: "all" } as const;
const read = <K extends AnalysisTool>(tool: K, options: Parameters<typeof analysisParams>[1] = { scope }) => {
  const result = readAnalysisSample(tool, analysisParams(tool, options));
  if (result.format !== "json" || result.view.kind !== tool) throw new Error("Expected selected report");
  return result.view as Extract<typeof result.view, { kind: K }>;
};
const params = (tool: AnalysisTool, v: Parameters<typeof analysisParams>[1] = { scope }) => analysisParams(tool, v);
function print(tool: AnalysisTool, opt: Parameters<typeof analysisParams>[1] = { scope }) {
  const q = params(tool, opt); q.set("format", "csv");
  const report = readAnalysisSample(tool, q);
  if (report.format !== "csv") throw new Error("Expected CSV");
  const [h, ...rows] = readCsv(report.csv);
  assert.ok(rows.every((r) => r.length === h.length));
  return { ...report, rows: rows.map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))) };
}

test("analysis rejects ambiguous pins, unbound selections, oversized windows and cross-channel sale anchors", () => {
  assert.equal(analysisOptions("channels", new URLSearchParams()).scope, null);
  const invalid = (tool: AnalysisTool, query: URLSearchParams) => assert.throws(() => analysisOptions(tool, query), { status: 400 });
  for (const q of ["from=2026-11-12", "day=2026-11-13", "format=csv", "page=999", "q=none"]) invalid("channels", new URLSearchParams(q));
  invalid("channels", params("channels", { scope: { ...scope, from: addDays(scope.to, -90) } }));
  invalid("channels", params("channels", { scope, day: "2026-11-19" }));
  invalid("channels", params("channels", { scope, page: 2 }));
  invalid("returns", params("returns", { scope, through: "2026-11-17" }));
  invalid("returns", params("returns", { scope: { ...scope, channel: "Trendyol" }, sale: { id: "S-01", channel: "Hepsiburada" } }));
  invalid("returns", params("returns", { scope, q: "a\u202Eb" }));
  const missingObservation = params("returns"); missingObservation.delete("through"); invalid("returns", missingObservation);
  const badPostings = params("returns"); badPostings.set("postings", "wrong"); invalid("returns", badPostings);
  badPostings.delete("postings"); badPostings.set("postingPage", "2"); invalid("returns", badPostings);
  invalid("versions", params("versions", { scope, base: 2 }));
  const dupe = params("versions"); dupe.append("base", "0"); invalid("versions", dupe);
  assert.throws(() => read("versions", { scope: { ...scope, version: 3 }, base: 1 }), { status: 404 });
  const pinned = new URL(analysisHref("returns", { workspace: "only-a" }, { scope, sale: { id: "HB-NEW", channel: "Hepsiburada" } }), "https://meridian.test").searchParams;
  assert.equal(analysisMode(pinned, undefined, false), "loading");
  assert.equal(analysisMode(pinned, undefined, true), "mismatch");
  assert.equal(analysisMode(pinned, "only-b", true), "mismatch");
  assert.equal(analysisMode(pinned, "only-a", true), "private");
  pinned.delete("workspace"); assert.equal(analysisMode(pinned, "only-a", true), "invalid");
  pinned.set("demo", "1"); assert.equal(analysisMode(pinned, "only-a", true), "demo");
});

test("channel totals, daily timeline and signed bridge tie out to the same recorded amounts", () => {
  const data = read("channels");
  assert.deepEqual(data.first, { from: "2026-11-05", to: "2026-11-11" });
  assert.equal(data.previous?.result, 123040);
  assert.equal(data.current?.result, 57560);
  assert.equal(data.resultDelta, -65480);
  assert.equal(data.compareIssue, null);
  assert.equal(data.movement.reduce((s, p) => s + p.delta!, 0), data.resultDelta);
  assert.equal(data.series.reduce((sum, v) => sum + (v.result ?? 0), 0), 57560);
  assert.equal(data.series.reduce((sum, v) => sum + (v.net ?? 0), 0), 206935);
  assert.equal(data.perChannel.reduce((sum, v) => sum + (v.current?.result ?? 0), 0), 57560);
  assert.deepEqual(data.perChannel.map((p) => p.current?.result), [160, 24900, 32500]);
  assert.equal(data.perChannel[2].current?.overhead, 2500);
  const old = read("channels", { scope: { ...scope, version: 1 } });
  assert.equal(old.compareIssue, "missing_cost");
  assert.equal(old.current?.missingCostLines, 1);
  assert.equal(old.current?.margin, null);
  assert.ok(old.movement.every((p) => p.delta === null));
});

test("channel proof excludes bank data, preserves zero versus absent and previews inclusive date boundaries", () => {
  const web = read("channels", { scope: { ...scope, channel: "Web mağazası" }, day: "2026-11-16" });
  assert.equal(web.perChannel.length, 1);
  assert.equal(web.series.find((r) => r.date === "2026-11-12")?.result, null);
  const sixteen = web.series.find((r) => r.date === "2026-11-16")!;
  assert.deepEqual([sixteen.net, sixteen.result], [0, -2500]);
  assert.equal(web.records.count, 1);
  assert.deepEqual([web.records.items[0].row.event.id, web.records.items[0].impact, web.records.items[0].sale], ["WEB-AD-2", -2500, null]);
  const eighteenth = read("channels", { scope, day: "2026-11-18" });
  assert.ok(eighteenth.records.items.every((p) => p.row.event.kind !== "transfer" && p.impact !== null));
  const historic = read("channels", { scope: { ...scope, from: "2000-01-01", to: "2000-01-01" } });
  assert.equal(historic.first, null);
  assert.equal(historic.compareIssue, "boundary");
  assert.equal(historic.current, null);
});

test("refund cohort separates returns of selected sales from all refund postings in that period", () => {
  const data = read("returns");
  assert.deepEqual([data.summary.saleNet, data.summary.lines, data.summary.sold, data.summary.gross, data.summary.credits, data.summary.amount, data.summary.units], [247500, 6, 9, 42000, 24000, 18000, 1]);
  assert.deepEqual([data.summary.withNet, data.summary.noRecords, data.summary.withReversal], [2, 3, 1]);
  assert.deepEqual([data.posted.amount, data.posted.preCohortAmount, data.posted.preCohortMovements], [40565, 22565, 4]);
  assert.equal(data.amountRate, 18000 / 247500 * 100);
  assert.ok(read("returns", { scope, state: "net", q: "masa duzenleyici" }).sales.items.every((r) => r.sale.event.id === "WEB-02"));
  const nobody = read("returns", { scope: { ...scope, channel: "Hepsiburada", from: "2026-11-16", to: "2026-11-16" } });
  assert.equal(nobody.summary.lines, 1);
  assert.equal(nobody.summary.movements, 0);
  assert.equal(nobody.amountRate, null);
});

test("old-sale posting proof traces the period total to its source and is independent of sale filters", () => {
  const all = read("returns", { scope, postings: "all" });
  assert.equal(all.postedRecords.count, 8);
  assert.equal(all.postedRecords.items.reduce((sum, row) => sum - row.impact!, 0), all.posted.amount);
  const earlierOptions = { scope, postings: "earlier" as const, state: "none" as const, q: "SKU-W03" };
  const earlier = read("returns", earlierOptions);
  assert.equal(earlier.sales.count, 1);
  assert.equal(earlier.postedRecords.count, 4);
  assert.equal(earlier.postedRecords.items.reduce((sum, row) => sum - row.impact!, 0), 22565);
  assert.ok(earlier.postedRecords.items.every((r) => r.earlierSale && r.sale && r.sale.date < scope.from));
  assert.deepEqual(earlier.summary, all.summary);
  const csv = print("returns", earlierOptions);
  assert.equal(csv.rows.filter((r) => r.section === "period_refund_evidence").length, 4);
  assert.ok(csv.rows.filter((r) => r.section === "period_refund_evidence").every((r) => r.status === "earlier_sale" && r.path.includes("postings=earlier")));
  const reversed = print("returns", { scope, postings: "all" }).rows.find((r) => r.event_id === "HR-REV")!;
  assert.equal(reversed.reversed_event_id, "HR-NEW");
  assert.deepEqual([reversed.source_amount_try, reversed.value], ["-240.00", "240.00"]);
});

test("observing the next day shows the exact reversal without eliminating its history or merging same IDs", () => {
  const one = { ...scope, from: "2026-11-12", to: "2026-11-12", channel: "Hepsiburada" } as const;
  const sale = { id: "HB-NEW", channel: "Hepsiburada" } as const;
  const seven = read("returns", { scope: one, through: "2026-11-17", sale });
  assert.deepEqual([seven.selected?.state, seven.selected?.amount, seven.selected?.units, seven.records.count], ["net", 24000, 1, 1]);
  const eight = read("returns", { scope: one, through: "2026-11-18", sale });
  assert.deepEqual([eight.selected?.state, eight.selected?.amount, eight.selected?.units, eight.records.count], ["reversed", 0, 0, 2]);
  assert.equal(eight.amountRate, 0);
  const first = eight.records.items[0].row;
  assert.equal(first.event.kind === "refund" && first.event.reverses, "HR-NEW");
  assert.equal(eight.records.items[0].impact, 24000);
  assert.equal(eight.records.items[1].impact, -24000);
  const early = { ...scope, from: "2026-11-06", to: "2026-11-07" };
  const sameId = (channel: "Hepsiburada" | "Trendyol") => read("returns", { scope: early, through: scope.to, sale: { id: "S-01", channel } });
  assert.equal(sameId("Hepsiburada").selected?.amount, 12000);
  assert.equal(sameId("Trendyol").selected?.amount, 16590);
  assert.throws(() => read("returns", { scope, sale: { id: "S-01", channel: "Trendyol" } }), { status: 404 });
});

test("version diff ties additions to recorded effect, but isolates bank and out-of-period cost coverage", () => {
  const report = read("versions");
  assert.deepEqual(report.counts, { all: 7, inside: 3, before: 3, after: 1 });
  assert.deepEqual(report.known, { movements: 2, effect: -5500, moneyExcluded: 1, earlierCosts: 2 });
  assert.equal(report.before.result, 63060);
  assert.equal(report.after.result, 57560);
  assert.equal(report.after.result! - report.before.result!, report.known.effect);
  assert.deepEqual([report.before.missingCostLines, report.after.missingCostLines], [1, 0]);
  const bank = read("versions", { scope, event: "transfer", stage: "inside" });
  assert.equal(bank.records.count, 1);
  assert.equal(bank.records.items[0].impact, null);
  assert.equal(bank.records.items[0].row.origin.file, "gec-kayit-banka.csv");
  assert.equal(bank.known.effect, report.known.effect, "list filters must not change summary");
  const after = read("versions", { scope, stage: "after" });
  assert.deepEqual(after.records.items.map((r) => [r.row.event.id, r.impact]), [["WEB-AFTER-2", null]]);
  const original = read("versions", { scope: { ...scope, version: 1 }, base: 0 });
  assert.equal(original.before.result, null);
  assert.equal(original.after.result, original.known.effect);
});

test("analysis CSV is pinned and complete across pages, with blanks not turned into zeros", () => {
  const opts = { scope, base: 0, stage: "inside" as const };
  const page = read("versions", opts);
  assert.equal(page.records.items.length, 12);
  assert.ok(page.records.count > 12);
  const all = print("versions", opts), next = print("versions", { ...opts, page: 2 });
  assert.equal(all.csv, next.csv);
  assert.equal(all.rows.filter((r) => r.section === "appended_records").length, page.records.count);
  assert.match(all.filename, /ornek-v2-2026-11-18/);
  assert.ok(all.rows.every((r) => r.source_mode === "synthetic" && r.path.includes("demo=1") && !r.path.includes("workspace=")));
  const bank = all.rows.find((r) => r.event_id === "TY-FINAL-T")!;
  assert.equal(bank.value, ""); assert.equal(bank.source_amount_try, "150.00");
  const returns = print("returns", { scope });
  assert.equal(returns.rows.find((r) => r.event_id === "HB-NEW" && r.key === "net_refund")?.value, "0.00");
  assert.equal(returns.rows.find((r) => r.event_id === "WEB-03" && r.key === "net_refund")?.value, "");
});
