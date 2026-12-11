import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "./commerce";
import { readCsv } from "./csv";
import { decisionHref, decisionOptions, skuEvidenceHref } from "./decision/location";
import { priceRules, samplePriceInput } from "./decision/price";
import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { isSource, ledgerRules, type StoredRow } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";
import { trialCsv, trialIcs } from "./trials/export";
import { trialList, trialListOptions } from "./trials/list";
import { trialHref, trialMode } from "./trials/location";
import { basisMaterial, observedSku, trialReview } from "./trials/measure";
import { freezeModel, nextTrialState, readTrialCommand, readTrialSeed, trialRules, trialTransitions, trialWindow, type TrialBasis, type TrialEntry, type TrialRecord } from "./trials/model";
import { demoTrialDay, readTrialExample } from "./trials/sample";

const id = "377b7fcc-a440-4733-8da6-65db3b31964b", req = "d4725920-03bb-4a5f-ab3f-9be453a8e9a9";
const basis: TrialBasis = { sku: "SKU-T01", channel: "Trendyol", version: 1, from: "2026-11-06", to: "2026-11-11" };
const seed = { action: "create", requestId: req, title: "  Termos fiyatı  ", hypothesis: " Yeni listede adedi ve iadeleri izle.\r\nVarsayımdır.  ", basis, start: "2026-11-12", plan: { rules: priceRules, input: samplePriceInput, choice: "b" } };
const rows = readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 }));
const book = openBook(rows);
const day = (d: string) => new URL(d, "https://meridian.test").searchParams;
const row = (event: StoredRow["event"]): StoredRow => ({ event, version: 2, origin: { file: "decision-trial.csv", row: 2 } });
function record(b = basis, start = seed.start): TrialRecord {
  const { requestId: _requestId, ...data } = readTrialSeed({ ...seed, basis: b, start });
  const actual = observedSku(book, b, b)!;
  return { ...data, rules: trialRules, ledgerRules, id, createdAt: "2026-11-11T00:00:00.000Z", baseline: actual.stats, product: actual.product, basisDigest: "fixture", model: freezeModel(data.plan.input) };
}
const getDemo = (trial: string) => {
  const detail = readTrialExample(new URLSearchParams({ trial }));
  if (!("record" in detail)) throw new Error("Expected demo decision");
  return detail;
};

test("trial windows are equal inclusive days, independent but disjoint, with a first review day after close", () => {
  const parsed = readTrialSeed(seed);
  assert.equal(parsed.title, "Termos fiyatı");
  assert.equal(parsed.hypothesis, "Yeni listede adedi ve iadeleri izle.\nVarsayımdır.");
  assert.deepEqual(parsed.window, { from: "2026-11-12", to: "2026-11-17", review: "2026-11-18", days: 6 });
  assert.deepEqual(trialWindow({ from: "2024-02-27", to: "2024-02-28" }, "2024-02-29"), { from: "2024-02-29", to: "2024-03-01", review: "2024-03-02", days: 2 });
  assert.deepEqual(trialWindow({ from: "2026-11-11", to: "2026-11-11" }, "2027-01-01"), { from: "2027-01-01", to: "2027-01-01", review: "2027-01-02", days: 1 });
  assert.equal(trialWindow({ from: addDays(basis.to, -89), to: basis.to }, seed.start).days, 90);
  assert.throws(() => trialWindow({ from: addDays(basis.to, -90), to: basis.to }, seed.start), { status: 400 });
  for (const start of [basis.to, "2026-02-29", "2099-12-31", "2100-01-01"]) assert.throws(() => readTrialSeed({ ...seed, start }), { status: 400 });
});

test("journal accepts bounded, canonical price inputs and text, not caller-supplied outcomes or ambiguous actions", () => {
  assert.deepEqual(readTrialSeed({ ...seed, requestId: req.toUpperCase() }).plan.input, samplePriceInput);
  for (const bad of [null, { ...seed, result: 0 }, { ...seed, basis: { ...basis, channel: "all" } }, { ...seed, basis: { ...basis, version: 0 } },
    { ...seed, basis: { ...basis, to: "2026-11-05" } }, { ...seed, basis: { ...basis, sku: "Wrong space" } }, { ...seed, title: "tab\tword" },
    { ...seed, hypothesis: "Harf denemesi\u202EE" }, { ...seed, title: "çok uzun".repeat(16) }, { ...seed, requestId: "bad" },
    { ...seed, plan: { ...seed.plan, rules: "forged" } }, { ...seed, plan: { ...seed.plan, input: { ...samplePriceInput, b: null } } }])
    assert.throws(() => readTrialSeed(bad), { status: 400 });
  const cmd = { action: "measure", trial: id, requestId: req, revision: 4, expectedVersion: 2, confirmCoverage: true, note: " Uyumluluğu inceledim. " };
  assert.equal(readTrialCommand(cmd).note, "Uyumluluğu inceledim.");
  for (const bad of [{ ...cmd, confirmCoverage: false }, { ...cmd, expectedVersion: "2" }, { ...cmd, revision: 0 }, { ...cmd, action: "note" }, { ...cmd, note: "   " }])
    assert.throws(() => readTrialCommand(bad), { status: 400 });
  assert.deepEqual(trialTransitions, { draft: ["start", "note", "cancel"], tracking: ["note", "measure", "cancel"], measured: [], cancelled: [] });
  assert.equal(nextTrialState("tracking", "note"), "tracking");
  assert.equal(nextTrialState("tracking", "measure"), "measured");
});

test("review waits for day after close and a dated same-channel profit source, not transfers, reserves or future postings", () => {
  const saved = record();
  const outdated = openBook([
    ...rows.filter(({ event }) => isSource(event) && event.date <= "2026-11-16"),
    row({ kind: "transfer", id: "B-NEW", date: "2026-11-18", channel: "Trendyol", batchId: "B-02", amount: 500 }),
    row({ kind: "charge", id: "R-NEW", date: "2026-11-18", channel: "Trendyol", category: "reserve", amount: 100, cash: "platform" }),
    row({ kind: "sale", id: "OTHER-CHANNEL", date: "2026-11-18", channel: "Hepsiburada", sku: basis.sku, product: "Başka alan", orderId: "T-1", lineId: "L-1", units: 1, gross: 500, discount: 0 }),
    row({ kind: "charge", id: "FUTURE-CHARGE", date: "2026-11-19", channel: "Trendyol", saleId: "S-01", category: "commission", amount: 50, cash: "platform" }),
  ]);
  assert.deepEqual(trialReview(saved, book, 1, "2026-11-17", () => false), { state: "window_open" });
  assert.deepEqual(trialReview(saved, outdated, 2, demoTrialDay, () => false), { state: "source_short", through: "2026-11-15", version: 2 });
  const reviewed = trialReview(saved, book, 1, demoTrialDay, () => false);
  assert.equal(reviewed.state, "ready");
  if (reviewed.state !== "ready") return;
  assert.equal(saved.baseline.result, 49825);
  assert.equal(saved.model.b?.quantities.base.earnings, 16800);
  assert.deepEqual(reviewed.preview, { version: 1, rules: ledgerRules, assessedOn: demoTrialDay, sourceThrough: demoTrialDay,
    result: { result: -2565, netSales: -2565, sold: 0, returned: 0, meanPrice: null, costed: 1, missingCost: 0, movements: 2 }, comparison: "observed", delta: -52390 });
});

test("material identity includes earlier COGS, ignores bank movements, and never turns missing support into zero", () => {
  const brief = { ...basis, from: "2026-11-09" };
  const older = row({ kind: "charge", id: "EARLY-COGS", date: "2026-11-08", channel: "Trendyol", saleId: "S-01", category: "cogs", amount: 1, cash: "external" });
  const transfer = row({ kind: "transfer", id: "ALTER-BANK", date: "2026-11-11", channel: "Trendyol", batchId: "O-1", amount: 1 });
  const material = basisMaterial(book, brief, brief);
  assert.deepEqual(basisMaterial(openBook([...rows, transfer].reverse()), brief, brief), material);
  assert.notDeepEqual(basisMaterial(openBook([...rows, older]), brief, brief), material);
  assert.deepEqual(observedSku(openBook([...rows, older]), brief, brief), observedSku(book, brief, brief), "earlier cost can change context without altering the reported number");
  assert.ok(material.some((r) => r.includes("C-01")));

  const variants = [[record(), true, "basis_changed", -2565], [record({ ...basis, sku: "SKU-T04" }), false, "missing_cost", 6925],
    [record({ ...basis, sku: "SKU-T02" }), false, "no_movement", null]] as const;
  for (const [saved, changed, comparison, result] of variants) {
    const check = trialReview(saved, book, 1, demoTrialDay, () => changed);
    assert.equal(check.state, "ready");
    if (check.state === "ready") assert.deepEqual([check.preview.comparison, check.preview.result?.result ?? null, check.preview.delta], [comparison, result, null]);
  }
  const zero = openBook([...rows, row({ kind: "charge", id: "ZERO-SKU-T01", date: "2026-11-15", channel: "Trendyol", saleId: "S-01", category: "operating", amount: -2565, cash: "external" })]);
  const zeroView = trialReview(record(), zero, 2, demoTrialDay, () => false);
  assert.ok(zeroView.state === "ready");
  assert.equal(zeroView.preview.comparison, "observed");
  assert.equal(zeroView.preview.result?.result, 0);
  assert.equal(zeroView.preview.delta, -49825);
});

test("calendar counts due today, uses the next seven inclusive days, and ignores closed or draft entries", () => {
  const make = (i: number, days: number, status: TrialEntry["status"] = "tracking"): TrialEntry => ({ id: String(i).padStart(2, "0"), title: `Karar ${i}`, createdAt: "2026-11-11T00:00:00.000Z", product: "Termos", sku: basis.sku, channel: basis.channel,
    status, revision: 2, window: { ...trialWindow(basis, seed.start), review: addDays(demoTrialDay, days) } });
  const entries = [make(3, 8), make(7, 7), make(6, 1), make(9, 0), make(5, -1), make(4, -1, "measured"), make(8, 0, "draft"), make(2, 0, "cancelled")];
  const board = trialList(entries, demoTrialDay, { filter: "due", page: 1 });
  assert.deepEqual(board.counts, { all: 8, due: 2, soon: 2, tracking: 5, draft: 1, measured: 1, cancelled: 1 });
  assert.deepEqual(board.calendar.map(({ id }) => id), ["05", "09", "06", "07", "03"]);
  assert.deepEqual(board.entries.items.map(({ id }) => id), ["05", "09"]);
  const paged = trialList(Array.from({ length: 23 }, (_, n) => make(n, n)), demoTrialDay, { filter: "all", page: 4 });
  assert.deepEqual([paged.entries.page, paged.entries.pages, paged.entries.items.length, paged.calendar.length], [2, 2, 11, 8]);
  for (const query of ["filter=all&filter=due", "page=00", "page=", "page=10000", "filter=everything", "version=1"]) assert.throws(() => trialListOptions(new URLSearchParams(query)), { status: 400 });
});

test("deep links carry an explicit boundary and exactly one SKU pin", () => {
  const bound = day(trialHref({ workspace: "own", trial: id }));
  assert.equal(trialMode(bound, undefined, false), "loading");
  assert.equal(trialMode(bound, undefined, true), "mismatch");
  assert.equal(trialMode(bound, "other", true), "mismatch");
  assert.equal(trialMode(bound, "own", true), "private");
  assert.equal(trialMode(day(trialHref({ demo: true, trial: id })), "own", true), "demo");
  assert.equal(trialMode(day(trialHref({ trial: id })), "own", true), "invalid");
  for (const q of ["demo=1&workspace=own", "demo=1&demo=1", "workspace=", "demo=1&trial=a&trial=b"])
    assert.equal(trialMode(new URLSearchParams(q), "own", true), "invalid");
  const { sku: _sku, ...scope } = basis;
  const pin = day(decisionHref({ scope: basis, focus: basis, workspace: "own" })); pin.delete("workspace");
  const parsed = decisionOptions(pin);
  assert.equal(parsed.pinned, true);
  assert.equal(parsed.focus?.sku, basis.sku);
  const proof = day(skuEvidenceHref(basis, { workspace: "own" }, basis));
  assert.deepEqual(proof.getAll("sku"), [basis.sku]);
  assert.deepEqual(Object.fromEntries(proof), { workspace: "own", ...scope, version: "1", tab: "profit", sku: basis.sku });
});

test("prepared CSV freezes model and measurement in different rows, with precise, workspace-bound proofs", () => {
  const original = getDemo(id);
  const detail = { ...original, record: { ...original.record, title: "=1+2", hypothesis: "@Test, deneme\n\"ikinci satır\"" } };
  const csv = trialCsv(detail, { workspace: "own" });
  assert.ok(csv.startsWith("\uFEFF"));
  const [header, ...data] = readCsv(csv);
  assert.ok(data.every((r) => r.length === header.length));
  const rr = data.map((r) => Object.fromEntries(header.map((key, i) => [key, r[i]])));
  assert.ok(rr.every(({ source_mode, title, revision }) => source_mode === "private" && title === "'=1+2" && revision === "3"));
  const selected = (type: string, metric: string) => rr.find((r) => r.kind === type && r.metric === metric)!;
  assert.equal(selected("context", "hypothesis").note, "'@Test, deneme\n\"ikinci satır\"");
  assert.equal(selected("scenario_not_actual", "b_base_result").value, "168.00");
  assert.equal(selected("scenario_not_actual", "a_base_result").value, "-237.00");
  assert.equal(selected("scenario_not_actual", "b_breakEvenPrice").value, "45.75");
  assert.equal(selected("baseline_actual", "result").value, "498.25");
  assert.equal(selected("frozen_actual", "result").value, "-25.65");
  assert.equal(selected("comparison", "observed_difference").value, "-523.90");
  assert.equal(selected("frozen_actual", "meanPrice").value, "");
  assert.deepEqual(day(selected("frozen_actual", "result").path).getAll("sku"), [basis.sku]);
  assert.equal(day(selected("frozen_actual", "result").path).get("workspace"), "own");
  assert.match(trialCsv(getDemo("b040a1e6-ecf1-49d6-a75b-e20d66cc611d"), { demo: true }), /scenario_not_actual/);
  assert.doesNotMatch(trialCsv(getDemo("b040a1e6-ecf1-49d6-a75b-e20d66cc611d"), { demo: true }), /frozen_actual/);
});

test("downloaded review calendar is local, all day, unfolds UTF-8 lines and escapes title punctuation", () => {
  const detail = getDemo("b040a1e6-ecf1-49d6-a75b-e20d66cc611d");
  const title = "Örnek, başlık; ".repeat(5) + "\\test\nnewline";
  const ical = trialIcs({ ...detail, record: { ...detail.record, title } }, true);
  assert.ok(ical.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75));
  const logical = ical.replaceAll("\r\n ", "");
  assert.match(logical, /DTSTART;VALUE=DATE:20261118\r\nDTEND;VALUE=DATE:20261119/);
  assert.match(logical, /DTSTAMP:20261112T080000Z/);
  assert.match(logical, /SUMMARY:Örnek Karar incelemesi: Örnek\\, başlık\\;.*\\\\test\\nnewline/);
  assert.doesNotMatch(logical, /ATTENDEE|VALARM|ORGANIZER|workspace=/);
  assert.throws(() => trialIcs(getDemo(id), true));
});
