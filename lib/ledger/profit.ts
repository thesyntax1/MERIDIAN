import type { Channel, ChannelFilter } from "../commerce";
import type { LedgerBook } from "./book";
import { affectsProfit, chargeCategories, compareText, eventKey, isSource, keyOf, refundDirection, type ChargeCategory, type InputRow, type LedgerEvent, type LedgerRange, type Sale, type SourceEvent } from "./model";

export type ProfitTotals = {
  eventCount: number; orders: number; soldUnits: number; returnedUnits: number;
  gross: number; discounts: number; refunds: number; netSales: number;
  charges: Record<ChargeCategory, number>; expenses: number; result: number | null; margin: number | null;
  costedLines: number; missingCostLines: number;
};
export type ProfitSku = ProfitTotals & { sku: string; product: string; channel: Channel };
export type ProfitChannel = ProfitTotals & { channel: Channel; overhead: number };
type Accumulator = ProfitTotals & { ordersSeen: Set<string>; saleKeys: Set<string> };

const start = (): Accumulator => ({
  eventCount: 0, orders: 0, soldUnits: 0, returnedUnits: 0, gross: 0, discounts: 0, refunds: 0, netSales: 0,
  charges: Object.fromEntries(chargeCategories.map((key) => [key, 0])) as Record<ChargeCategory, number>, expenses: 0,
  result: null, margin: null, ordersSeen: new Set(), saleKeys: new Set(), costedLines: 0, missingCostLines: 0,
});

function include(totals: Accumulator, event: SourceEvent, sale?: Sale) {
  totals.eventCount++;
  if (sale) totals.saleKeys.add(keyOf(sale));
  if (event.kind === "sale") {
    totals.ordersSeen.add(`${event.channel}:${event.orderId}`);
    totals.soldUnits += event.units;
    totals.gross += event.gross;
    totals.discounts += event.discount;
  } else if (event.kind === "refund") {
    totals.returnedUnits += refundDirection(event) * event.units;
    totals.refunds += refundDirection(event) * event.amount;
  } else totals.charges[event.category] += event.amount;
}

function finish({ ordersSeen, saleKeys, ...t }: Accumulator, costs: Set<string>): ProfitTotals {
  t.orders = ordersSeen.size;
  for (const key of saleKeys) {
    if (costs.has(key)) t.costedLines++;
    else t.missingCostLines++;
  }
  t.netSales = t.gross - t.discounts - t.refunds;
  t.expenses = chargeCategories.filter(affectsProfit).reduce((sum, category) => sum + t.charges[category], 0);
  t.result = t.eventCount ? t.netSales - t.expenses : null;
  t.margin = t.result !== null && t.netSales > 0 && t.missingCostLines === 0 ? t.result / t.netSales * 100 : null;
  return t;
}

// Both order and period views use this walk: version is fixed by the book, posting dates are inclusive.
// Cost evidence at or before the cutoff is distinct from which cost movements enter this period.
function walkProfit<Row extends InputRow>(book: LedgerBook<Row>, range: LedgerRange, channel: ChannelFilter,
  visit: (row: Row, event: SourceEvent, saleRow: Row | undefined, sale: Sale | undefined) => void) {
  const costs = new Set<string>();
  for (const row of book.rows) {
    const { event } = row;
    if (event.date > range.to) break;
    if (channel !== "all" && event.channel !== channel) continue;
    if (!isSource(event) || (event.kind === "charge" && !affectsProfit(event.category))) continue;
    const saleKey = event.kind === "sale" ? keyOf(event) : event.saleId ? eventKey("sale", event.channel, event.saleId) : undefined;
    if (saleKey && event.kind === "charge" && event.category === "cogs") costs.add(saleKey);
    if (event.date < range.from) continue;
    const saleRow = event.kind === "sale" ? row : saleKey ? book.byKey.get(saleKey) : undefined;
    const sale = saleRow?.event.kind === "sale" ? saleRow.event : undefined;
    visit(row, event, saleRow, sale);
  }
  return costs;
}

// Period movements, not a sale cohort: a late refund changes its own posting period, not its original sale period.
export function calculateProfit(book: LedgerBook, range: LedgerRange, channel: ChannelFilter) {
  const total = start();
  const skus = new Map<string, { sku: string; product: string; nameDate: string; channel: Channel; data: Accumulator }>();
  const byChannel = new Map<Channel, { overhead: number; data: Accumulator }>();
  const costs = walkProfit(book, range, channel, (_row, event, _saleRow, sale) => {
    include(total, event, sale);
    let channelGroup = byChannel.get(event.channel);
    if (!channelGroup) { channelGroup = { overhead: 0, data: start() }; byChannel.set(event.channel, channelGroup); }
    include(channelGroup.data, event, sale);
    if (!sale) {
      if (event.kind === "charge") channelGroup.overhead += event.amount;
      return;
    }
    const skuKey = `${sale.channel}:${sale.sku}`;
    let group = skus.get(skuKey);
    if (!group) {
      group = { sku: sale.sku, product: sale.product, nameDate: sale.date, channel: sale.channel, data: start() };
      skus.set(skuKey, group);
    } else if (sale.date > group.nameDate) { group.product = sale.product; group.nameDate = sale.date; }
    include(group.data, event, sale);
  });
  return {
    totals: finish(total, costs),
    skus: [...skus.values()].map(({ sku, product, channel, data }): ProfitSku => ({ sku, product, channel, ...finish(data, costs) }))
      .sort((a, b) => (b.result ?? 0) - (a.result ?? 0) || compareText(a.channel, b.channel) || compareText(a.sku, b.sku)),
    channels: [...byChannel.entries()].map(([channel, { overhead, data }]): ProfitChannel => ({ channel, overhead, ...finish(data, costs) }))
      .sort((a, b) => compareText(a.channel, b.channel)),
  };
}

export type OrderKey = { id: string; channel: Channel };
export type OrderProfit = OrderKey & ProfitTotals & { lastMovement: string };
export type ProfitEvidence<Row extends InputRow> = { row: Row; sale: Row; impact: number };

function signedImpact(event: SourceEvent) {
  if (event.kind === "sale") return event.gross - event.discount;
  if (event.kind === "refund") return -refundDirection(event) * event.amount || 0;
  return -event.amount || 0;
}

/** Null means this row does not enter the recorded profit ledger, not a zero impact. */
export function recordedImpact(event: LedgerEvent): number | null {
  return isSource(event) && (event.kind !== "charge" || affectsProfit(event.category)) ? signedImpact(event) : null;
}

/** Exact in-period movements behind the SKU bridge, with the original sale anchor when it predates the window. */
export function skuProfitEvidence<Row extends InputRow>(book: LedgerBook<Row>, range: LedgerRange, channel: ChannelFilter, sku: string) {
  const rows: ProfitEvidence<Row>[] = [];
  walkProfit(book, range, channel, (row, event, saleRow, sale) => {
    if (saleRow && sale?.sku === sku) rows.push({ row, sale: saleRow, impact: signedImpact(event) });
  });
  return rows;
}

export function calculateOrders<Row extends InputRow>(book: LedgerBook<Row>, range: LedgerRange, channel: ChannelFilter, focus?: OrderKey) {
  const groups = new Map<string, { key: OrderKey; data: Accumulator; lastMovement: string }>();
  const evidence: ProfitEvidence<Row>[] = [];
  let unassignedExpenses = 0, unassignedCount = 0;
  const costs = walkProfit(book, range, channel, (row, event, saleRow, sale) => {
    if (!sale || !saleRow) {
      if (event.kind === "charge") { unassignedExpenses += event.amount; unassignedCount++; }
      return;
    }
    if (focus && (focus.id !== sale.orderId || focus.channel !== sale.channel)) return;
    const id = `${sale.channel}:${sale.orderId}`;
    let order = groups.get(id);
    if (!order) { order = { key: { id: sale.orderId, channel: sale.channel }, data: start(), lastMovement: event.date }; groups.set(id, order); }
    order.lastMovement = event.date;
    include(order.data, event, sale);
    if (focus) evidence.push({ row, sale: saleRow, impact: signedImpact(event) });
  });
  const items = [...groups.values()].map(({ key, data, lastMovement }): OrderProfit => ({ ...key, ...finish(data, costs), lastMovement }));
  const assigned = items.length ? items.reduce((sum, order) => sum + (order.result ?? 0), 0) : null;
  return {
    items: items.sort((a, b) => compareText(b.lastMovement, a.lastMovement) || compareText(a.channel, b.channel) || compareText(a.id, b.id)),
    evidence, assigned, unassignedExpenses, periodResult: items.length || unassignedCount ? (assigned ?? 0) - unassignedExpenses : null,
  };
}
