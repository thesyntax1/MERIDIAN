import { addDays } from "../commerce";
import { planHeaders, planNames } from "./input";
import { historyDays, type PlanFile, type PlanKind, type Settings, type Stock } from "./model";

export const sampleStockDate = "2026-11-18";
export const sampleStock: Stock[] = [
  { sku: "SKU-101", product: "Kamp Termosu", onHand: 5, unitCost: 22500, lead: 6 },
  { sku: "SKU-201", product: "Günlük Sırt Çantası", onHand: 28, unitCost: 41000, lead: 8 },
  { sku: "SKU-301", product: "Atölye Lambası", onHand: 3, unitCost: 17500, lead: 12 },
  { sku: "SKU-401", product: "Kanvas Çanta", onHand: 140, unitCost: 12500, lead: 4 },
  { sku: "SKU-501", product: "Kahve Filtresi", onHand: 12, unitCost: 3500, lead: 5 },
  { sku: "SKU-601", product: "Yedek Şarj Seti", onHand: 32, unitCost: 29000, lead: 45 },
];
export const sampleSettings: Settings = { budget: 9_000_00, reviewDays: 14, percentile: 90 };
export const sampleStockCsv = ["snapshot_date,sku,product,on_hand,unit_cost,lead_days", ...sampleStock.map((p) => `${sampleStockDate},${p.sku},${p.product},${p.onHand},${(p.unitCost / 100).toFixed(2)},${p.lead}`)].join("\n") + "\n";
const csv = (kind: PlanKind, data: string[]) => ({ kind, name: planNames[kind], csv: [planHeaders[kind].join(","), ...data].join("\n") + "\n" });
const dates = Array.from({ length: historyDays }, (_, i) => addDays(sampleStockDate, i + 1 - historyDays));

export const samplePlanFiles: PlanFile[] = [
  csv("demand", dates.flatMap((date, i) => sampleStock.flatMap((p, index) => {
    if (index === 4 && i === 90) return []; // missing record, not zero
    const censored = index === 2 && i === 94;
    const units = index === 0 ? 4 + Number(i % 6 === 0) : index === 1 ? [3, 9, 2, 2, 2, 8, 2][i % 7] : index === 3 ? 0 : 2;
    return [`${date},${p.sku},${censored ? 0 : units},${censored ? "censored" : "observed"}`];
  }))),
  csv("incoming", [
    `PO-100,L1,SKU-101,${addDays(sampleStockDate, 4)},8`,
    `PO-100,L2,SKU-201,${addDays(sampleStockDate, 6)},10`,
    `PO-099,L1,SKU-201,${addDays(sampleStockDate, -1)},20`,
    `PO-098,L1,SKU-601,${addDays(sampleStockDate, -4)},12`,
    `PO-155,L1,SKU-101,${addDays(sampleStockDate, 24)},48`,
  ]),
  csv("policy", ["SKU-101,6,12", "SKU-201,5,10"]),
];
