import type { LedgerBook } from "./book";
import { eventKey, type StoredRow } from "./model";

/** Match recorded COGS to an explicit sale cohort, not the posting-period expense total. */
export function saleCostRecords(book: LedgerBook<StoredRow>, saleKeys: ReadonlySet<string>, through: string) {
  const costsBySale = new Map<string, number>(), costs: StoredRow[] = [];
  if (saleKeys.size) for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > through) break;
    if (e.kind !== "charge" || e.category !== "cogs" || !e.saleId) continue;
    const key = eventKey("sale", e.channel, e.saleId);
    if (!saleKeys.has(key)) continue;
    costsBySale.set(key, (costsBySale.get(key) ?? 0) + e.amount);
    costs.push(row);
  }
  return { costsBySale, costs };
}
