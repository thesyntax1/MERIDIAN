import { parsePlanFiles } from "../replenishment/input";
import { buildStockPlan } from "../replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockDate } from "../replenishment/sample";
import { fundedLines, projectPurchase } from "./journal";
import type { PurchaseEvent, PurchaseSeed } from "./model";

const orders = parsePlanFiles(samplePlanFiles, new Set(sampleStock.map(({ sku }) => sku)), sampleStockDate).inputs;
const plan = (budget: number) => buildStockPlan(sampleStock, sampleStockDate, orders, { ...sampleSettings, budget });
const first = fundedLines(plan(sampleSettings.budget).rows).find((r) => r.sku === "SKU-101")!;
const second = fundedLines(plan(4_000_000).rows).find((r) => r.sku === "SKU-201")!;
const document = (sku: string, id: string, supplier: string, line: typeof first): PurchaseSeed => ({ id,
  source: { plan: "sample", inventory: "sample", cut: sampleStockDate, digest: "sample" },
  supplierCode: sku, supplier, note: "Sentetik örnek · planlanan kalem.", lines: [line], createdAt: "2026-11-18T07:00:00Z", actor: "Örnek operatör",
});
const events = (movements: PurchaseEvent["movement"][]): PurchaseEvent[] => movements.map((movement, i) => ({ revision: i + 1, at: `${movement.date}T08:00:00Z`, actor: "Örnek operatör", movement }));
export const purchaseSampleDay = "2026-11-26";
export const purchaseSample = [
  { seed: document("KUZEY", "kuzey001", "Kuzey Ambalaj", first), events: events([
    { kind: "confirm", date: "2026-11-19", eta: "2026-11-22", document: "KZ-218", note: "İlk teslim günü teyit edildi." },
    { kind: "receive", date: "2026-11-22", sku: first.sku, units: 12, document: "IRS-584", note: "İlk koliler teslim alındı." },
    { kind: "reschedule", date: "2026-11-27", sku: first.sku, eta: "2026-12-01", document: "KZ-219", note: "Kalan kolilerin vadesi güncellendi." },
    { kind: "cancel", date: "2026-11-28", sku: first.sku, units: 6, document: "KZ-220", note: "Bir koli karşılıklı onayla iptal edildi." },
    { kind: "receive", date: "2026-12-03", sku: first.sku, units: 18, document: "IRS-623", note: "Son teslim alındı; altı adet iptal kalır." },
  ]) },
  { seed: document("MAVI", "mavi0002", "Mavi Aksesuar", second), events: events([
    { kind: "confirm", date: "2026-11-19", eta: "2026-11-24", document: "MV-380", note: "Tek teslim partisi teyit edildi." },
    { kind: "receive", date: "2026-11-23", sku: second.sku, units: second.units, document: "IRS-601", note: "Gönderinin tamamı alındı." },
  ]) },
];
export const samplePositions = (cut: string = purchaseSampleDay) => purchaseSample.map(({ seed, events }) => projectPurchase(seed, events, cut));
