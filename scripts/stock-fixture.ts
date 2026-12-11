import { join } from "node:path";
import { csvLimit } from "../lib/csv";
import { normalizeImport } from "../lib/imports";
import { parsePlanFiles, planFileLimit, planNames } from "../lib/replenishment/input";
import { maxPlanSkus, planKinds, type Stock } from "../lib/replenishment/model";
import { samplePlanFiles, sampleStockCsv } from "../lib/replenishment/sample";
import { readBounded } from "./pilot-io";

const name = "ornek-stok-kesimi.csv";
export const stockFixture = [{ name, csv: sampleStockCsv }, ...samplePlanFiles];
export async function readStockFixture(dir: string) {
  const inventory = { name, csv: await readBounded(join(dir, name), csvLimit) };
  const payload = normalizeImport("inventory", inventory.csv);
  if (payload.kind !== "inventory" || payload.count > maxPlanSkus) throw new Error("Stok kesimi geçersiz.");
  const { date, products } = payload.data;
  const stock: Stock[] = products.map((p) => ({ sku: p.sku, product: p.name, onHand: p.onHand!, unitCost: p.unitCost!, lead: p.lead! }));
  const files = await Promise.all(planKinds.map(async (kind) => ({ kind, name: planNames[kind], csv: await readBounded(join(dir, planNames[kind]), planFileLimit(kind)) })));
  return { ...parsePlanFiles(files, new Set(stock.map(({ sku }) => sku)), date), date, stock, inventory };
}
