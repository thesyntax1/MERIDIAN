import type { LedgerBook } from "../ledger/book";
import { compareText, eventKey, ledgerRules, refundDirection, type Sale, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import { analysisRules, type AnalysisContext, type AnalysisOptions, type ReturnState } from "./query";
import { inPeriod, matchesChannel, sourceRecord, sourceSort } from "./source";

type Totals = { credits: number; gross: number; amount: number; units: number; movements: number; reversals: number };
const empty = (): Totals => ({ credits: 0, gross: 0, amount: 0, units: 0, movements: 0, reversals: 0 });
type SaleRow = Omit<StoredRow, "event"> & { event: Sale };
export type PostedRefund = ReturnType<typeof sourceRecord> & { earlierSale: boolean };
export type ReturnLine = Totals & { sale: SaleRow; last: string | null; state: Exclude<ReturnState,"all"> };

export function returnAnalysis(book: LedgerBook<StoredRow>, context: AnalysisContext, options: AnalysisOptions) {
  const { scope, through } = context;
  const cohort = new Map<string, ReturnLine>();
  const summary = { ...empty(), sold: 0, saleNet: 0, lines: 0, orders: 0, withNet: 0, withReversal: 0, noRecords: 0 };
  const posted = { ...empty(), preCohortMovements: 0, preCohortAmount: 0 };
  const orders = new Set<string>();
  const proof: ReturnType<typeof sourceRecord>[] = [], periodProof: PostedRefund[] = [];
  let observedThrough: string | null = null;
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > through) break;
    if (!matchesChannel(e, scope.channel)) continue;
    if (e.kind === "sale" || e.kind === "refund") observedThrough = e.date;
    if (e.kind !== "sale" || !inPeriod(e.date, scope)) continue;
    orders.add(`${e.channel}:${e.orderId}`);
    summary.sold += e.units; summary.saleNet += e.gross - e.discount;
    cohort.set(eventKey("sale", e.channel, e.id), { ...empty(), sale: { ...row, event: e }, last: null, state: "none" });
  }
  const key = options.sale ? eventKey("sale", options.sale.channel, options.sale.id) : null;
  const selected = key ? cohort.get(key) : null;
  if (key && !selected) throw new OrderReadError(404, "Bu satış, seçili kanal ve satış döneminde bulunamadı.");
  for (const row of book.rows) {
    const { event: e } = row;
    if (e.date > through) break;
    if (e.kind !== "refund" || !matchesChannel(e, scope.channel)) continue;
    const saleKey = eventKey("sale", e.channel, e.saleId), line = cohort.get(saleKey);
    const direction = refundDirection(e);
    const apply = (totals: Totals) => {
      totals.movements++; totals.units += direction * e.units; totals.amount += direction * e.amount;
      if (direction > 0) totals.gross += e.amount;
      else { totals.credits += e.amount; totals.reversals++; }
    };
    if (line) {
      apply(line); apply(summary); line.last = e.date;
      if (saleKey === key) proof.push(sourceRecord(book, row));
    }
    if (inPeriod(e.date, scope)) {
      apply(posted);
      if (!line) { posted.preCohortMovements++; posted.preCohortAmount += direction * e.amount; }
      if (options.postings === "all" || (options.postings === "earlier" && !line)) periodProof.push({ ...sourceRecord(book, row), earlierSale: !line });
    }
  }
  const needle = searchKey(options.q);
  const lines: ReturnLine[] = [];
  for (const line of cohort.values()) {
    line.state = line.amount > 0 || line.units > 0 ? "net" : line.movements ? "reversed" : "none";
    if (line.state === "net") summary.withNet++;
    if (line.reversals) summary.withReversal++;
    if (!line.movements) summary.noRecords++;
    const { id, sku, product, orderId, channel } = line.sale.event;
    if ((options.state === "all" || options.state === line.state) && (!needle || searchKey(`${id} ${sku} ${product} ${orderId} ${channel}`).includes(needle))) lines.push(line);
  }
  summary.orders = orders.size; summary.lines = cohort.size;
  lines.sort((a, b) => b.amount - a.amount || b.units - a.units || sourceSort(a.sale, b.sale));
  proof.sort((a, b) => sourceSort(a.row, b.row));
  periodProof.sort((a, b) => sourceSort(a.row, b.row));
  const board = { ...context, kind: "returns" as const, rules: analysisRules, ledgerRules, pinned: !!options.scope, summary, posted, observedThrough,
    amountRate: summary.movements && summary.saleNet > 0 ? summary.amount / summary.saleNet * 100 : null,
    unitRate: summary.movements && summary.sold > 0 ? summary.units / summary.sold * 100 : null,
    state: options.state, q: options.q, sales: paginate(lines, options.page, 12), selected: selected ?? null, records: paginate(proof, options.proofPage, 12),
    postings: options.postings, postedRecords: paginate(periodProof, options.postingPage, 12) };
  return { board, lines, proof, periodProof };
}
export type ReturnBoard = ReturnType<typeof returnAnalysis>["board"];
