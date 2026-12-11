import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { sampleFiles } from "../ledger/sample";
import { parsePlanFiles } from "../replenishment/input";
import { buildStockPlan } from "../replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockDate } from "../replenishment/sample";
import { ledgerSignals, stockSignals } from "./findings";
import type { Domain, Fingerprinted, QueueFilter, Sources } from "./model";
import { liveCase, queue } from "./queue";

let fixture: { current: Fingerprinted[]; sources: Sources } | undefined;
function example() {
  if (fixture) return fixture;
  const book = openBook(readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 })));
  const stock = buildStockPlan(sampleStock, sampleStockDate, parsePlanFiles(samplePlanFiles, new Set(sampleStock.map((s) => s.sku)), sampleStockDate).inputs, sampleSettings);
  const signals = [...ledgerSignals(book, 1), ...stockSignals(stock, null)];
  return fixture = {
    current: signals.map(({ finding }) => ({ finding, fingerprint: "sample" })),
    sources: { ledgerVersion: 1, ledgerCut: book.rows.at(-1)?.event.date ?? null, stock: { id: null, date: stock.asOf, fresh: true }, hasStockSnapshot: true },
  };
}

export const briefingSampleDay = sampleStockDate;
export function exampleQueue(filter: QueueFilter = "active", domain: Domain | "all" = "all", page = 1) {
  const { current, sources } = example();
  return queue(current, [], sources, { filter, domain, page });
}
export function exampleCase(key: string) {
  const row = example().current.find(({ finding }) => finding.key === key);
  return row ? liveCase(row) : null;
}
