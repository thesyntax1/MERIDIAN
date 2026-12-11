import { sourceRecord } from "../analysis/source";
import type { LedgerBook } from "../ledger/book";
import { keyOf, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { recordedImpact } from "../ledger/profit";
import { saleCostRecords } from "../ledger/sale-cost";
import { paginate } from "../ledger/view";
import { roundRatio } from "./model";
import type { PlanContext, PlanOptions } from "./query";
import { orderKey, planCatalog, salesIn, saleSort, type PlanSale } from "./source";

export function bundleAnalysis(book: LedgerBook<StoredRow>, context: PlanContext, { pair, proofPage }: PlanOptions) {
  const { scope } = context, sales = salesIn(book, scope), catalog = planCatalog(sales);
  const chosen = pair ? sales.filter(({ event: e }) => e.sku === pair.a || e.sku === pair.b) : [];
  const { costsBySale, costs } = saleCostRecords(book, new Set(chosen.map(({ event }) => keyOf(event))), scope.to);
  function basis(sku: string) {
    const lines: PlanSale[] = chosen.filter(({ event }) => event.sku === sku);
    if (!lines.length) throw new OrderReadError(404, "İki SKU’nun da bu kanalda ve dönemde satış kaydı olmalı.");
    const units = lines.reduce((n, r) => n + r.event.units, 0), sales = lines.reduce((n, r) => n + r.event.gross - r.event.discount, 0);
    let cogs = 0, covered = 0;
    for (const { event } of lines) { const v = costsBySale.get(keyOf(event)); if (v !== undefined) { covered++; cogs += v; } }
    return { sku, product: lines.at(-1)!.event.product, units, sales, cogs: covered ? cogs : null, covered, lines: lines.length,
      orders: new Set(lines.map(({ event }) => orderKey(event))).size, unitPrice: roundRatio(sales, units), unitCost: covered === lines.length ? roundRatio(cogs, units) : null };
  }
  const products = pair ? [basis(pair.a), basis(pair.b)] as const : null;
  const proof = [...chosen, ...costs].sort(saleSort).map((row) => sourceRecord(book, row, recordedImpact(row.event)));
  return { board: { ...context, kind: "bundle" as const, catalog, pair, products, proof: paginate(proof, proofPage, 10) }, proof };
}
export type BundleBoard = ReturnType<typeof bundleAnalysis>["board"];
