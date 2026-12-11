import { inPeriod, matchesChannel } from "../analysis/source";
import { channels, type Channel } from "../commerce";
import type { LedgerBook } from "../ledger/book";
import { compareText, type Sale, type StoredRow } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";
import { paginate } from "../ledger/view";
import { searchKey } from "../search";
import type { GrowthContext, GrowthOptions, PairKey } from "./query";

export const basketSkuCap = 20;
export type BasketProduct = { sku: string; product: string; orders: number };
export type BasketPair = PairKey & { first: BasketProduct; second: BasketProduct; together: number; orders: number; support: number; givenFirst: number; givenSecond: number; lift: number; thin: boolean };
export type BasketLine = Omit<StoredRow, "event"> & { event: Sale };
type Basket = { id: string; channel: Channel; from: string; to: string; lines: BasketLine[]; skus: string[] };
const key = (channel: Channel, id: string) => `${channel}:${id}`;
export const pairId = (r: PairKey) => `${r.channel}:${r.left}:${r.right}`;

export function basketAnalysis(book: LedgerBook<StoredRow>, context: GrowthContext, options: GrowthOptions) {
  const { scope } = context;
  const candidate = new Map<string, BasketLine[]>();
  // Include no truncated basket: first find candidates in the period, then check all their sale lines in this version.
  for (const { event } of book.rows) if (event.kind === "sale" && matchesChannel(event, scope.channel) && inPeriod(event.date, scope)) candidate.set(key(event.channel, event.orderId), []);
  for (const row of book.rows) if (row.event.kind === "sale") candidate.get(key(row.event.channel, row.event.orderId))?.push({ ...row, event: row.event });
  const baskets: Basket[] = [];
  const summary = channels.filter((c) => scope.channel === "all" || scope.channel === c).map((channel) => ({ channel, accepted: 0, multi: 0, split: 0, wide: 0 }));
  const byChannel = new Map(summary.map((s) => [s.channel, s]));
  const products = new Map<string, BasketProduct & { date: string }>();
  for (const lines of candidate.values()) {
    const { channel, orderId, date: from } = lines[0].event, to = lines.at(-1)!.event.date;
    const group = byChannel.get(channel)!;
    if (from < scope.from || to > scope.to) { group.split++; continue; }
    const skus = [...new Set(lines.map(({ event }) => event.sku))].sort(compareText);
    if (skus.length > basketSkuCap) { group.wide++; continue; }
    group.accepted++; if (skus.length > 1) group.multi++;
    baskets.push({ id: orderId, channel, from, to, lines, skus });
    for (const sku of skus) {
      const e = lines.findLast(({ event }) => event.sku === sku)!.event;
      const k = key(channel, sku), p = products.get(k);
      if (!p) products.set(k, { sku, product: e.product, orders: 1, date: e.date });
      else { p.orders++; if (p.date < e.date) { p.date = e.date; p.product = e.product; } }
    }
  }
  const count = new Map<string, PairKey & { together: number }>();
  for (const b of baskets) {
    const skus = b.skus.filter((sku) => products.get(key(b.channel, sku))!.orders >= options.minimum);
    for (let a = 0; a < skus.length; a++) for (let z = a + 1; z < skus.length; z++) {
      const entry = { channel: b.channel, left: skus[a], right: skus[z] }, id = pairId(entry), prev = count.get(id);
      if (prev) prev.together++;
      else count.set(id, { ...entry, together: 1 });
    }
  }
  const needle = searchKey(options.q);
  let selected: BasketPair | null = null, qualifying = 0;
  const filtered: BasketPair[] = [];
  for (const [id, r] of count) {
    if (r.together < options.minimum) continue;
    qualifying++;
    const from = products.get(key(r.channel, r.left))!, to = products.get(key(r.channel, r.right))!;
    const first = { sku: from.sku, product: from.product, orders: from.orders }, second = { sku: to.sku, product: to.product, orders: to.orders };
    const orders = byChannel.get(r.channel)!.accepted;
    const pair = { ...r, first, second, orders, support: r.together / orders * 100, givenFirst: r.together / first.orders * 100,
      givenSecond: r.together / second.orders * 100, lift: r.together * orders / (first.orders * second.orders), thin: orders < 20 || r.together < 5 };
    if (options.pair && id === pairId(options.pair)) selected = pair;
    if (!needle || searchKey(`${r.left} ${first.product} ${r.right} ${second.product} ${r.channel}`).includes(needle)) filtered.push(pair);
  }
  if (options.pair && !selected) throw new OrderReadError(404, "Bu ürün çifti seçili kesim ve ortak sipariş eşiğinde bulunamadı.");
  filtered.sort((a, b) => (options.basketSort === "lift" ? b.lift - a.lift : 0) || b.together - a.together || b.lift - a.lift || compareText(pairId(a), pairId(b)));
  const proof = selected ? baskets.filter((b) => b.channel === selected!.channel && b.skus.includes(selected!.left) && b.skus.includes(selected!.right))
    .map(({ id, channel, from, to, skus, lines }) => {
      const chosen = lines.filter(({ event }) => event.sku === selected!.left || event.sku === selected!.right);
      return { id, channel, from, to, width: skus.length, lines: chosen, lineCount: chosen.length };
    })
    .sort((a, b) => compareText(b.to, a.to) || compareText(a.id, b.id)) : [];
  const totals = summary.reduce((sum, row) => ({ accepted: sum.accepted + row.accepted, multi: sum.multi + row.multi, split: sum.split + row.split, wide: sum.wide + row.wide }), { accepted: 0, multi: 0, split: 0, wide: 0 });
  const page = paginate(proof, options.proofPage, 8);
  return { board: { ...context, kind: "baskets" as const, q: options.q, minimum: options.minimum, sort: options.basketSort, qualifying, summary, totals,
    items: paginate(filtered, options.page, 12), selected, proof: { ...page, items: page.items.map((p) => ({ ...p, lines: p.lines.slice(0, 12) })) } }, filtered, proof };
}
export type BasketBoard = ReturnType<typeof basketAnalysis>["board"];
