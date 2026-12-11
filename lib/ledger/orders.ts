import { channels, type Channel, type ChannelFilter } from "../commerce";
import type { LedgerBook } from "./book";
import type { LedgerScope, Page } from "./contracts";
import { compareText, eventKey, identifierPattern, isLedgerDate, ledgerRules, maxLedgerEvents, type LedgerRange, type StoredRow } from "./model";
import { calculateOrders, type OrderKey, type OrderProfit, type ProfitEvidence } from "./profit";
import { paginate } from "./view";

export type OrderList = {
  scope: LedgerScope; head: number; bounds: LedgerRange; rules: string; q: string;
  totals: { assigned: number | null; unassignedExpenses: number; periodResult: number | null };
  orders: Page<OrderProfit>;
};
export type OrderDetail = {
  scope: LedgerScope; rules: string; order: OrderProfit; records: Page<ProfitEvidence<StoredRow>>;
  batches: Page<{ id: string; date: string }>;
};

type Params = Pick<URLSearchParams, "get" | "getAll">;
export class OrderReadError extends Error {
  constructor(readonly status: 400 | 404, message: string) { super(message); this.name = "OrderReadError"; }
}
const invalid = (message: string): never => { throw new OrderReadError(400, message); };

export function orderReadOptions(query: Params) {
  const unique = ["order", "orderChannel", "channel", "version", "from", "to", "q", "page", "recordPage", "batchPage"];
  if (unique.some((key) => query.getAll(key).length > 1)) invalid("Bir filtre birden fazla kez gönderilemez.");
  const rawId = query.get("order"), rawChannel = query.get("orderChannel");
  const channel = (query.get("channel") ?? "all") as ChannelFilter;
  if (channel !== "all" && !channels.includes(channel)) invalid("Geçerli bir kanal seçin.");
  const q = (query.get("q") ?? "").trim();
  if (q && !/^[A-Za-z0-9_.-]{1,80}$/.test(q)) invalid("Sipariş araması en fazla 80 harf, rakam, nokta, alt çizgi veya kısa çizgi içerebilir.");
  const from = query.get("from"), to = query.get("to");
  if ((from !== null && !isLedgerDate(from)) || (to !== null && !isLedgerDate(to)) || (from && to && from > to)) invalid("Geçerli ve sıralı işlem tarihleri seçin.");
  const rawVersion = query.get("version");
  if (rawVersion !== null && (!/^\d{1,5}$/.test(rawVersion) || Number(rawVersion) > maxLedgerEvents)) invalid("Geçerli bir defter sürümü seçin.");
  const version = rawVersion === null ? null : Number(rawVersion);
  const pageNumber = (name: string) => {
    const raw = query.get(name) ?? "1";
    if (!/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > maxLedgerEvents) invalid("Geçerli bir sayfa seçin.");
    return Number(raw);
  };
  let focus: OrderKey | undefined;
  if (rawId !== null || rawChannel !== null) {
    if (!rawId || !identifierPattern.test(rawId) || !channels.includes(rawChannel as Channel)) invalid("Geçerli bir sipariş kimliği ve kanal seçin.");
    if (version === null || !from || !to || query.get("channel") === null) invalid("Sipariş dayanağı için defter sürümü, tarih aralığı ve kanal gerekli.");
    if (channel !== "all" && rawChannel !== channel) invalid("Sipariş kanalı, seçili kapsamda değil.");
    focus = { id: rawId!, channel: rawChannel as Channel };
  }
  return { from, to, channel, version, focus, q, page: pageNumber("page"), recordPage: pageNumber("recordPage"), batchPage: pageNumber("batchPage") };
}

type Opts = ReturnType<typeof orderReadOptions>;
export function orderVersion(requested: number | null, head: number) {
  const version = requested ?? head;
  if (version > head) throw new OrderReadError(404, "Finans defteri sürümü bulunamadı.");
  return version;
}

export function orderScope(options: Opts, head: number, bounds: LedgerRange): LedgerScope {
  const version = orderVersion(options.version, head);
  const from = options.from ?? bounds.from, to = options.to ?? bounds.to;
  if (from > to) invalid("Başlangıç tarihi kesimden sonra olamaz.");
  return { version, from, to, channel: options.channel };
}

export function orderBoard(book: LedgerBook<StoredRow>, scope: LedgerScope, head: number, bounds: LedgerRange, options: Opts): OrderList | OrderDetail {
  const { focus, q, page, recordPage, batchPage } = options;
  const { items, evidence, assigned, unassignedExpenses, periodResult } = calculateOrders(book, scope, scope.channel, focus);
  if (!focus) return { scope, head, bounds, rules: ledgerRules, q, totals: { assigned, unassignedExpenses, periodResult },
    orders: paginate(items.filter(({ id }) => id.toLowerCase().includes(q.toLowerCase())), page, 16) };
  if (!items.length) throw new OrderReadError(404, "Siparişin bu defter sürümünde ve seçili tarihlerde kayıtlı kâr hareketi yok.");
  // Only direct, temporally valid source anchors. No allocation of a batch's bank amount to an order.
  const related = new Map<string, { id: string; date: string }>();
  for (const { event } of book.rows) {
    if (event.date > scope.to) break;
    if (event.date < scope.from || event.channel !== focus.channel || (event.kind !== "allocation" && event.kind !== "statement") || !event.sourceKind || !event.sourceId) continue;
    const source = book.byKey.get(eventKey(event.sourceKind, event.channel, event.sourceId))?.event;
    if (!source || source.date > event.date) continue;
    const sale = source.kind === "sale" ? source : (source.kind === "refund" || source.kind === "charge") && source.saleId ? book.byKey.get(eventKey("sale", source.channel, source.saleId))?.event : null;
    if (sale?.kind === "sale" && sale.orderId === focus.id) related.set(event.batchId, { id: event.batchId, date: event.date });
  }
  return { scope, rules: ledgerRules, order: items[0], records: paginate(evidence, recordPage, 12),
    batches: paginate([...related.values()].sort((a, b) => compareText(b.date, a.date) || compareText(a.id, b.id)), batchPage, 8) };
}
