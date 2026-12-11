import { openBook } from "../ledger/book";
import { tryText } from "../ledger/export";
import { ledgerHeaders, readLedgerPackage } from "../ledger/input";
import { orderVersion } from "../ledger/orders";
import type { LedgerFile, LedgerKind } from "../ledger/model";
import { controlContext, controlOptions, type ControlTool } from "./query";
import { controlReport } from "./report";
import { controlSourceDay } from "./source";
import type { Channel } from "../commerce";

const T = "Trendyol", H = "Hepsiburada", W = "Web mağazası";
const day = (n: number) => `2026-11-${String(n).padStart(2, "0")}`;
const sku = (n: number) => `SKU-C0${n}`;
// Unit prices and costs are TRY here; the canonical CSV parser converts them to cents.
type Example = [id: string, day: number, channel: Channel, number: number, product: string, units: number, gross: number, discount: number, cost: number | null, costDay: number];
const entries: Example[] = [
  ["T-C-05", 5, T, 1, "Katlanır Sehpa", 4, 420, 20, 200, 6], ["T-C-09", 9, T, 1, "Katlanır Sehpa", 6, 420, 20, 200, 10],
  ["T-C-06", 6, T, 2, "Kanvas Organizer", 20, 80, 10, 25, 7], ["H-C-07", 7, H, 1, "Masa Üstü Raf", 5, 180, 0, 95, 7],
  ["W-C-10-X", 10, W, 4, "Bez Kılıf", 3, 100, 0, 55, 11], ["W-C-08-F", 8, W, 5, "Bambu Tepsi", 2, 200, 0, 80, 9],
  ["T-C-12", 12, T, 1, "Katlanır Sehpa", 7, 450, 20, 225, 13], ["T-C-15", 15, T, 1, "Katlanır Sehpa", 8, 450, 20, 225, 16],
  ["T-C-13", 13, T, 2, "Kanvas Organizer", 10, 90, 15, null, 14], ["H-C-14", 14, H, 1, "Masa Üstü Raf", 4, 200, 10, null, 18],
  ["H-C-16-R", 16, H, 6, "Saklama Fişi", 1, 100, 0, 40, 16], ["W-C-15-N", 15, W, 3, "Duvar Askısı", 4, 130, 10, 60, 16],
  ["W-C-16-Z", 16, W, 0, "Dekor Etiketi", 1, 0, 0, 0, 16], ["W-C-18-F", 18, W, 5, "Bambu Tepsi", 2, 200, 0, 80, 18],
];
const money = (lira: number) => tryText(lira * 100);
const sales: string[] = [], charges: string[] = [];
const cost = (id: string, date: number, channel: Channel, amount: number) => [`COGS-${id}`, day(date), channel, id, "cogs", money(amount), "external"].join(",");
for (const [id, date, channel, n, name, units, gross, discount, cogs, costAt] of entries) {
  const oid = id === "T-C-12" || id === "H-C-14" ? "K-SHARED" : `ORD-${id}`;
  sales.push([id, day(date), channel, oid, "L1", sku(n), name, units, money(units * gross), money(units * discount)].join(","));
  if (cogs !== null) charges.push(cost(id, costAt, channel, cogs * units));
  if (gross > 0) charges.push([`FEE-${id}`, day(date), channel, id, "commission", tryText(units * (gross - discount) * 10), "platform"].join(","));
}
charges.push(`AD-01,${day(13)},${T},,advertising,300.00,external`, `OPS-01,${day(16)},${W},,operating,150.00,external`, `SHIP-12,${day(12)},${T},T-C-12,shipping,60.00,platform`,
  `RES-01,${day(16)},${T},,reserve,80.00,platform`, `MAH-01,${day(16)},${H},,withholding,35.00,platform`);
const pack = (kind: LedgerKind, name: string, rows: string[]): LedgerFile => ({ kind, name: `kontrol-${name}.csv`, csv: `${ledgerHeaders[kind].join(",")}\n${rows.join("\n")}\n` });
export const controlSamplePacks = [
  [pack("sale", "satis", sales), pack("charge", "gider", charges), pack("refund", "iade", [`R-OLD,${day(12)},${T},T-C-05,0,45.00,`, `R-NEW,${day(18)},${W},W-C-15-N,1,120.00,`]),
    pack("allocation", "dagitim", [`A-T12,${day(13)},${T},K-1113,sale,T-C-12,1500.00,`, `A-H14,${day(15)},${H},K-1113,sale,H-C-14,760.00,`, `A-H16,${day(16)},${H},K-1113,sale,H-C-16-R,100.00,`,
      `A-W15,${day(16)},${W},K-1116,sale,W-C-15-N,480.00,`, `A-T09,${day(9)},${T},K-1109,sale,T-C-09,1000.00,`]),
    pack("statement", "ekstre", [`ST-T12,${day(14)},${T},K-1113,sale,T-C-12,1470.00`, `ST-H14,${day(16)},${H},K-1113,sale,H-C-14,750.00`, `ST-H16,${day(16)},${H},K-1113,sale,H-C-16-R,110.00`,
      `ST-W15,${day(17)},${W},K-1116,sale,W-C-15-N,480.00`, `ST-T09,${day(9)},${T},K-1109,sale,T-C-09,1000.00`]),
    pack("transfer", "banka", [`BK-T12,${day(15)},${T},K-1113,1460.00`, `BK-H15,${day(18)},${H},K-1113,860.00`, `BK-T09,${day(12)},${T},K-1109,1000.00`])],
  [pack("charge", "sonradan-gelen-gider", [cost("T-C-13", 14, T, 270), cost("H-C-14", 18, H, 400), `AD-CREDIT,${day(18)},${T},,advertising,-75.00,external`]),
    pack("transfer", "banka-takibi", [`BK-T12-2,${day(18)},${T},K-1113,10.00`, `BK-W15-ZERO,${day(18)},${W},K-1116,0.00`])],
] as const;
const today = day(18), head = 2;
const books = controlSamplePacks.map((_, i) => openBook(controlSamplePacks.slice(0, i + 1).flatMap((p, v) => readLedgerPackage(p).rows.map((r) => ({ ...r, version: v + 1 })))));
export const controlSampleBook = (version: number) => books[orderVersion(version, head) - 1];
export function readControlSample(tool: ControlTool, search: URLSearchParams) {
  const opts = controlOptions(tool, search);
  const book = controlSampleBook(opts.scope?.version ?? head);
  const latest = controlSourceDay(book, tool, today, opts.scope?.channel);
  return controlReport(book, controlContext(opts, head, latest, today), opts, { demo: true });
}
