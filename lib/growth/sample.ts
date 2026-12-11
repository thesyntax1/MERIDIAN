import type { Channel } from "../commerce";
import { openBook, type LedgerBook } from "../ledger/book";
import { tryText } from "../ledger/export";
import { ledgerHeaders, readLedgerPackage } from "../ledger/input";
import type { LedgerFile, LedgerKind, StoredRow } from "../ledger/model";
import { CostPlanError, prepareCosts, readCostCommand, type CostPreview } from "./cost-plan";
import { growthContext, growthOptions, type GrowthTool } from "./query";
import { growthReport } from "./report";

const catalog = {
  A: ["SKU-G01", "Kamp Termosu", 490_00, 20_00, 210_00], B: ["SKU-G02", "Termos Kılıfı", 130_00, 5_00, 44_00],
  C: ["SKU-G03", "Filtre Seti", 85_00, 5_00, 28_00], D: ["SKU-G04", "Kanvas Çanta", 245_00, 15_00, 114_00],
  E: ["SKU-G05", "Temizleme Fırçası", 35_00, 0, 8_00], F: ["SKU-G06", "Keten Sepet", 260_00, 0, 105_00],
  G: ["SKU-G07", "Etek Askısı", 48_00, 0, 18_00], H: ["SKU-G08", "Cam Matara", 300_00, 10_00, 126_00],
  Z: ["SKU-G00", "Hediye Klips", 0, 0, 0], O: ["SKU-GOLD", "Eski Seri Mug", 120_00, 0, 60_00],
} as const;
type Product = keyof typeof catalog;
type Order = [id: string, day: number, products: string];
const plans: [channel: Channel, prefix: string, orders: Order[]][] = [
  ["Trendyol", "T", [["G-701", 5, "ABA"], ["G-702", 6, "AB"], ["G-703", 7, "ABC"], ["G-704", 8, "ABC"], ["G-705", 9, "A"], ["G-706", 10, "AD"], ["G-707", 11, "AD"], ["G-708", 12, "BC"],
    ["G-709", 13, "CD"], ["G-710", 14, "D"], ["G-711", 16, "E"], ["G-712", 18, "C"], ["G-SPLIT", 3, "B"], ["G-SPLIT", 5, "E"], ["G-OLD", 3, "O"]]],
  ["Hepsiburada", "H", [["G-701", 5, "AC"], ["G-802", 7, "AC"], ["G-803", 9, "A"], ["G-804", 11, "C"], ["G-805", 15, "DZ"], ["G-806", 18, "AD"]]],
  ["Web mağazası", "W", [["G-901", 6, "EH"], ["G-902", 10, "H"], ["G-903", 14, "FG"], ["G-904", 17, "F"]]],
];
const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
const sales: string[] = [], charges: string[] = [];
const rows = new Map<string, number>();
for (const [channel, prefix, orders] of plans) for (const [order, date, products] of orders) for (const [i, code] of [...products].entries()) {
  const [sku, originalName, price, discount, cost] = catalog[code as Product];
  const key = `${prefix}-${order}`, index = (rows.get(key) ?? 0) + 1; rows.set(key, index);
  const id = `${key}-${index}`, label = channel === "Hepsiburada" && code === "A" ? "Ofis Termosu" : originalName;
  const units = order === "G-701" && prefix === "T" && i === 1 ? 2 : 1;
  sales.push([id, day(date), channel, order, `L${index}`, sku, label, units, tryText(price * units), tryText(discount * units)].join(","));
  if (!["T-G-710-1", "T-G-711-1", "W-G-902-1"].includes(id)) charges.push([`C-${id}`, day(id === "T-G-712-1" ? 19 : date), channel, id, "cogs", tryText(cost * units), "external"].join(","));
  if (price) charges.push([`F-${id}`, day(date), channel, id, "commission", tryText(Math.floor((price - discount) * units / 10)), "platform"].join(","));
}
const file = (kind: LedgerKind, name: string, contents: string[]): LedgerFile => ({ kind, name, csv: `${ledgerHeaders[kind].join(",")}\n${contents.join("\n")}\n` });
export const growthSamplePacks = [
  [file("sale", "ornek-portfoy-satislari.csv", sales), file("charge", "ornek-portfoy-giderleri.csv", charges),
    file("refund", "ornek-gecmis-iade.csv", [`G-R-OLD,${day(12)},Trendyol,T-G-OLD-1,0,35.00,`])],
  [file("charge", "ornek-sonradan-gelen-maliyet.csv", [`G-ZERO,${day(16)},Trendyol,T-G-711-1,cogs,0.00,external`, `G-OVERHEAD,${day(18)},Trendyol,,advertising,25.00,external`]),
    file("refund", "ornek-kismi-fiyat-iadesi.csv", [`G-R-03,${day(18)},Trendyol,T-G-703-2,0,45.00,`])],
] as const;
const books: LedgerBook<StoredRow>[] = [openBook<StoredRow>([]), ...growthSamplePacks.map((_, i) => openBook(growthSamplePacks.slice(0, i + 1).flatMap((pack, n) => readLedgerPackage(pack).rows.map((row) => ({ ...row, version: n + 1 })))))];
const bounds = { from: day(3), to: day(19) }, head = 2, cutoff = day(18);
export const growthSampleCut = cutoff;
export const growthSampleHead = head;
export const growthSampleBook = (version: number) => books[version];
export function readGrowthSample(tool: GrowthTool, query: URLSearchParams) {
  const opts = growthOptions(tool, query), context = growthContext(opts, head, bounds, cutoff);
  // growthContext rejects a nonexistent version before indexing the two synthetic books.
  const book = books[context.scope.version];
  return growthReport(book, context, opts, { demo: true });
}
export function demoCosts(input: unknown): CostPreview {
  const opts = readCostCommand(input);
  if (opts.action !== "preview" || opts.scope.version !== head) throw new CostPlanError(409, "Örnekte yalnız güncel kesimin ön izlemesi yapılabilir; defter kaydı oluşturulmaz.");
  return { ...prepareCosts(books[2], opts, cutoff, (_, i) => `G-SAMPLE-COST-${i + 1}`).preview, fingerprint: null };
}
