import assert from "node:assert/strict";
import { test } from "node:test";
import { readCsv } from "./csv";
import { purchaseSignals } from "./ops/purchases";
import { incomingCsv, purchaseCsv } from "./purchases/export";
import { readDraft, readMovement } from "./purchases/input";
import { incomingAt, overdueRows, projectPurchase, purchaseBoard } from "./purchases/journal";
import { istanbulDay, type PurchaseEvent, type PurchaseMovement } from "./purchases/model";
import { purchaseSample, samplePositions } from "./purchases/sample";
import { parsePlanFiles } from "./replenishment/input";
import { samplePlanFiles } from "./replenishment/sample";

const { seed, events } = purchaseSample[0];
const skus = new Set(["SKU-101", "SKU-201"]);
const one = (v: number) => projectPurchase(seed, events, undefined, v);
const summarize = (v: number) => {
  const p = one(v), [r] = p.rows;
  return [p.state, r.units, r.received, r.cancelled, r.remaining, p.confirmation?.eta ?? null, r.eta, p.totals.openCost, r.onTime];
};

test("purchase journal conserves units and records first promise independently of the latest ETA", () => {
  assert.deepEqual(summarize(0), ["draft", 36, 0, 0, 0, null, null, 0, 0]);
  assert.deepEqual(summarize(1), ["ordered", 36, 0, 0, 36, "2026-11-22", "2026-11-22", 810000, 0]);
  assert.deepEqual(summarize(2), ["partial", 36, 12, 0, 24, "2026-11-22", "2026-11-22", 540000, 12]);
  assert.deepEqual(summarize(3), ["partial", 36, 12, 0, 24, "2026-11-22", "2026-12-01", 540000, 12]);
  assert.deepEqual(summarize(4), ["partial", 36, 12, 6, 18, "2026-11-22", "2026-12-01", 405000, 12]);
  assert.deepEqual(summarize(5), ["closed", 36, 30, 6, 0, "2026-11-22", "2026-12-01", 0, 12]);
  const lateUnderFirst = projectPurchase(seed, [...events.slice(0, 3), { ...events[4], revision: 4, movement: { kind: "receive", sku: "SKU-101", date: "2026-11-29", units: 24, note: "İkinci parti", document: "IRS-NEW" } }]);
  assert.equal(lateUnderFirst.state, "received");
  assert.equal(lateUnderFirst.totals.onTime, 12, "new promise cannot improve first-promise score");
});

test("effective-day cuts return only confirmed residuals, without carrying later receipt, ETA or cancellation backward", () => {
  const expected = [
    ["2026-11-18", []], ["2026-11-19", [["SKU-101", 36, "2026-11-22"], ["SKU-201", 50, "2026-11-24"]]],
    ["2026-11-22", [["SKU-101", 24, "2026-11-22"], ["SKU-201", 50, "2026-11-24"]]],
    ["2026-11-26", [["SKU-101", 24, "2026-11-22"]]], ["2026-11-27", [["SKU-101", 24, "2026-12-01"]]],
    ["2026-11-28", [["SKU-101", 18, "2026-12-01"]]], ["2026-12-03", []],
  ] as const;
  for (const [cut, rows] of expected) assert.deepEqual(incomingAt(samplePositions(cut), skus).lines.map((r) => [r.sku, r.units, r.eta]), rows, cut);
  const only = incomingAt(samplePositions("2026-11-22"), new Set(["SKU-101"]));
  assert.equal(only.excluded, 1);
  assert.deepEqual(parsePlanFiles([
    { ...samplePlanFiles[0], csv: samplePlanFiles[0].csv.split("\n").filter((line) => !line || line.startsWith("date,") || line.includes(",SKU-101,")).join("\n") },
    { kind: "incoming", name: "feed.csv", csv: incomingCsv(only.lines) },
  ], new Set(["SKU-101"]), "2026-11-22").inputs.incoming, only.lines);
});

test("movement rules reject unordered or malformed journals, unconfirmed changes, excess units and repeated documents", () => {
  const more = (v: number, movement: PurchaseMovement) => projectPurchase(seed, [...events.slice(0, v), { revision: v + 1, at: "test", actor: "test", movement }]);
  const receipt = events[1].movement as Extract<PurchaseMovement, { units: number }>;
  const reschedule = events[2].movement as Extract<PurchaseMovement, { kind: "reschedule" }>;
  assert.throws(() => projectPurchase(seed, [{ ...events[0], revision: 2 }]), /sürümünde/);
  assert.throws(() => more(0, receipt), /Önce/);
  assert.throws(() => more(1, { ...receipt, date: "2026-11-18" }), /önce olamaz/);
  assert.throws(() => more(1, { ...receipt, units: 0 }), /pozitif/);
  assert.throws(() => more(1, { ...receipt, units: 37 }), /aşamaz/);
  assert.throws(() => more(2, receipt), /zaten kayıtlı/);
  assert.throws(() => more(3, { ...reschedule, eta: "2026-12-03" }), /zaten kayıtlı/);
  assert.throws(() => more(2, { ...reschedule, eta: "2026-11-26" }), /Yeni vade/);
  assert.throws(() => more(2, { kind: "void", date: "2026-11-25", note: "Geçersiz geri alış" }), /Yalnız taslak/);
  assert.throws(() => more(5, { ...receipt, date: "2026-12-03", document: "IRS-NEW" }), /açık adet yok/);
  const voided = more(0, { kind: "void", date: "2026-11-18", note: "Başka plan seçildi" });
  assert.equal(voided.state, "void");
  assert.equal(voided.rows[0].remaining, 0);
  assert.throws(() => projectPurchase(seed, [...voided.events, { ...events[0], revision: 2 } satisfies PurchaseEvent]), /Geri çekilmiş/);
});

test("late findings name order revision; vendor metrics and CSVs cannot mistake an ETA or a draft for a receipt", () => {
  const late = samplePositions("2026-11-26");
  assert.equal(overdueRows(one(1), "2026-11-22").length, 0, "today is not late yet in the register");
  assert.deepEqual(purchaseSignals(late, "2026-11-26").map((x) => x.finding.source), [{ type: "purchaseOrder", id: seed.id, revision: 2, sku: "SKU-101", date: "2026-11-22" }]);
  const { totals, items, vendors } = purchaseBoard(late, "2026-11-26", "late", 1, "kuzey");
  assert.equal(items.count, 1);
  assert.deepEqual(totals, { draft: 0, open: 1, late: 1, openCost: 540000, received: 62 });
  const done = purchaseBoard(samplePositions("2026-12-04"), "2026-12-04", "all", 1, "");
  assert.equal(vendors.find((v) => v.code === "KUZEY")?.onTime, 12);
  assert.deepEqual(done.vendors.find((v) => v.code === "KUZEY"), { code: "KUZEY", name: "Kuzey Ambalaj", confirmed: 1, received: 30, onTime: 12, open: 0, overdue: 0, cancelled: 6 });
  const unsafe = { ...one(0), seed: { ...seed, supplier: '=formül,"tedarikçi"', note: "+kopyalanan not" } };
  const cols = (text: string) => {
    const [head, row] = readCsv(text); return Object.fromEntries(head.map((field, i) => [field, row[i]]));
  };
  assert.equal(cols(purchaseCsv(unsafe, "order")).supplier, "'" + unsafe.seed.supplier);
  assert.equal(cols(purchaseCsv(unsafe, "order")).open_units, "");
  assert.equal(cols(purchaseCsv(unsafe, "journal")).note, "'+kopyalanan not");
  const ready = cols(purchaseCsv(one(4), "order"));
  assert.equal(ready.view_revision, "4");
  assert.equal(ready.original_eta, "2026-11-22"); assert.equal(ready.current_eta, "2026-12-01");
  assert.equal(ready.open_units, "18"); assert.equal(ready.unit_cost_try, "225.00");
});

test("purchase input canonicalizes IDs, rejects repeated or future units, and uses Istanbul business days", () => {
  const id = "182ba485-d444-47e6-b11b-80ccdfa72771";
  const raw = { plan: id.toUpperCase(), requestId: id, supplier: " Tedarikçi A ", supplierCode: "kuzey-01", note: " Sayım sonrası ", skus: ["SKU-201", "SKU-101"] };
  assert.deepEqual(readDraft(raw), { ...raw, plan: id, supplier: "Tedarikçi A", supplierCode: "KUZEY-01", note: "Sayım sonrası", skus: ["SKU-101", "SKU-201"] });
  assert.throws(() => readDraft({ ...raw, skus: ["SKU-101", "SKU-101"] }), /farklı fonlanan/);
  const receipt = { kind: "receive", date: "2026-11-18", document: "irs-001", note: "Parti teslim edildi.", sku: "SKU-101", units: 12 };
  assert.deepEqual(readMovement(receipt, "2026-11-18"), { ...receipt, document: "IRS-001" });
  for (const units of [0, -1, 10.5, "3", 1_000_000]) assert.throws(() => readMovement({ ...receipt, units }, "2026-11-18"), /pozitif tam adet/);
  assert.throws(() => readMovement({ ...receipt, date: "2026-11-31" }, "2026-12-01"), /Geçerli bir tarih/);
  assert.throws(() => readMovement({ ...receipt, date: "2026-11-19" }, "2026-11-18"), /bugünden sonra/);
  assert.equal(istanbulDay(new Date("2026-11-18T21:00:00Z")), "2026-11-19");
});
