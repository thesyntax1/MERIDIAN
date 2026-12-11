/** TRY amounts are integer kuruş. Expense fields are positive deductions. */
export const expenseKeys = ["refunds", "cogs", "fees", "shipping", "advertising", "taxes", "other"] as const;
export type ExpenseKey = (typeof expenseKeys)[number];
export const expenseLabels: Record<ExpenseKey, string> = {
  refunds: "İadeler", cogs: "Ürün maliyeti", fees: "Komisyonlar", shipping: "Kargo",
  advertising: "Reklam", taxes: "Vergi ve kesintiler", other: "Diğer giderler",
};

export const channels = ["Trendyol", "Hepsiburada", "Web mağazası"] as const;
export type Channel = (typeof channels)[number];
export type ChannelFilter = Channel | "all";
export type WindowDays = 1 | 7 | 30 | 90;
export type Entry = Record<ExpenseKey, number> & {
  date: string; sku: string; channel: Channel; orders: number; units: number; gross: number;
  orderId?: string; lineId?: string; payoutRef?: string;
};
export type Product = {
  sku: string; name: string; style: string; price?: number; unitCost?: number; onHand?: number; lead?: number; dailyBase?: number;
};
export type Settlement = {
  id: string; date: string; channel: Channel; received: number | null; reason: string;
} & ({ matching: "reference" } | { matching?: "period"; salesStart: string; salesEnd: string });
export type Dataset = {
  entries: Entry[]; products: Product[]; settlements: Settlement[]; endDate: string;
  salesMode?: "daily" | "orders"; inventoryDate?: string; paymentDate?: string;
};
export type Totals = Record<ExpenseKey, number> & {
  orders: number; units: number; gross: number; netSales: number; profit: number; margin: number;
};
export type ProductResult = Product & Totals & { previous: Totals; marginChange: number | null };

export function addDays(day: string, step: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + step);
  return date.toISOString().slice(0, 10);
}

export function getPeriod(end: string, days: WindowDays) {
  return { start: addDays(end, 1 - days), end, previousStart: addDays(end, 1 - days * 2), previousEnd: addDays(end, -days) };
}

export function summarize(entries: Entry[]): Totals {
  const t: Totals = {
    orders: 0, units: 0, gross: 0, refunds: 0, cogs: 0, fees: 0, shipping: 0,
    advertising: 0, taxes: 0, other: 0, netSales: 0, profit: 0, margin: 0,
  };
  const uniqueOrders = new Set<string>();
  for (const e of entries) {
    if (e.orderId) uniqueOrders.add(`${e.channel}:${e.orderId}`);
    else t.orders += e.orders;
    t.units += e.units;
    t.gross += e.gross;
    for (const key of expenseKeys) t[key] += e[key];
  }
  t.orders += uniqueOrders.size;
  t.netSales = t.gross - t.refunds;
  t.profit = t.gross - expenseKeys.reduce((sum, key) => sum + t[key], 0);
  t.margin = t.netSales > 0 ? (t.profit / t.netSales) * 100 : 0;
  return t;
}

export function percentChange(now: number, before: number): number | null {
  return before === 0 ? null : ((now - before) / Math.abs(before)) * 100;
}

export function makeReport(source: Dataset, days: WindowDays, channel: ChannelFilter) {
  const period = getPeriod(source.endDate, days);
  const entries: Entry[] = [];
  const previousEntries: Entry[] = [];
  let earliest = source.endDate;
  for (const row of source.entries) {
    if (row.date < earliest) earliest = row.date;
    if (channel !== "all" && row.channel !== channel) continue;
    if (row.date >= period.start && row.date <= period.end) entries.push(row);
    else if (row.date >= period.previousStart && row.date <= period.previousEnd) previousEntries.push(row);
  }
  const totals = summarize(entries);
  const previous = summarize(previousEntries);
  const hasPrevious = earliest <= period.previousStart && previousEntries.length > 0;
  const groups = (rows: Entry[], key: "sku" | "channel" | "date") => {
    const map = new Map<string, Entry[]>();
    for (const row of rows) {
      const bucket = map.get(row[key]);
      if (bucket) bucket.push(row);
      else map.set(row[key], [row]);
    }
    return map;
  };
  const productsBySku = groups(entries, "sku");
  const priorBySku = groups(previousEntries, "sku");
  const products: ProductResult[] = source.products.filter((p) => productsBySku.has(p.sku)).map((p) => {
    const current = summarize(productsBySku.get(p.sku) ?? []);
    const prior = summarize(priorBySku.get(p.sku) ?? []);
    return { ...p, ...current, previous: prior, marginChange: hasPrevious && current.netSales > 0 && prior.netSales > 0 ? current.margin - prior.margin : null };
  }).sort((a, b) => b.profit - a.profit);
  const salesByChannel = groups(entries, "channel");
  const channelResults = channels.map((name) => ({ name, ...summarize(salesByChannel.get(name) ?? []) })).sort((a, b) => b.profit - a.profit);
  const byDate = groups(entries, "date");
  const daily = Array.from({ length: days }, (_, i) => {
    const date = addDays(period.start, i);
    return { date, ...summarize(byDate.get(date) ?? []) };
  });
  return { period, days, totals, previous, products, daily, channelResults, hasPrevious };
}

export type Report = ReturnType<typeof makeReport>;

export function detectAnomalies(products: ProductResult[]) {
  return products.flatMap((p) => {
    if (p.orders < 12 || p.previous.orders < 12 || p.marginChange === null || p.marginChange > -5 || p.previous.gross <= 0 || p.gross <= 0) return [];
    const drivers = expenseKeys.map((key) => ({
      key, delta: ((p[key] / p.gross) - (p.previous[key] / p.previous.gross)) * 100,
    })).sort((a, b) => b.delta - a.delta);
    return [{ ...p, driver: drivers[0], impact: Math.round((p.previous.margin - p.margin) * p.netSales / 100) }];
  }).sort((a, b) => b.impact - a.impact);
}

export function forecastInventory(source: Dataset) {
  const recent = new Map<string, number>();
  const asOf = source.inventoryDate ?? source.endDate;
  const start = addDays(asOf, -27);
  const historyReady = source.entries.some((row) => row.date <= start) && source.entries.some((row) => row.date >= asOf);
  for (const row of source.entries) {
    if (row.date >= start && row.date <= asOf) recent.set(row.sku, (recent.get(row.sku) ?? 0) + row.units);
  }
  return source.products.flatMap((p) => {
    if (p.onHand === undefined || p.lead === undefined || p.unitCost === undefined) return [];
    const rate = historyReady ? (recent.get(p.sku) ?? 0) / 28 : null;
    const coverage = rate !== null && rate > 0 ? p.onHand / rate : null;
    const status: "unknown" | "slow" | "risk" | "healthy" = !historyReady ? "unknown" : coverage === null || coverage > 65 ? "slow" : coverage <= p.lead ? "risk" : "healthy";
    return [{
      ...p, onHand: p.onHand, lead: p.lead, rate, coverage, status, asOf,
      stockout: coverage === null || coverage > 365 ? null : addDays(asOf, Math.ceil(coverage)),
      reorder: rate === null ? null : Math.max(0, Math.ceil((p.lead + 7) * rate - p.onHand)), tied: p.unitCost * p.onHand,
    }];
  }).sort((a, b) => (a.coverage ?? Infinity) - (b.coverage ?? Infinity));
}

/** The model nets recorded returns and marketplace fees. Other costs are not assumed withheld. */
export function settlementBasis(entries: Entry[], reference: Settlement) {
  const lines = entries.filter((row) => row.channel === reference.channel && (
    reference.matching === "reference" ? row.payoutRef === reference.id : row.date >= reference.salesStart && row.date <= reference.salesEnd
  ));
  const { gross, refunds, fees, orders } = summarize(lines);
  const dates = lines.map((row) => row.date).sort();
  const orderIds = Array.from(new Set(lines.flatMap((row) => row.orderId ? [row.orderId] : []))).sort();
  const invalidDate = reference.matching === "reference" && lines.some((row) => row.date > reference.date);
  return { gross, refunds, fees, expected: gross - refunds - fees, lineCount: lines.length, orders, orderIds, invalidDate, start: dates[0], end: dates.at(-1) };
}

export function reconcile(source: Dataset, window: Pick<Report["period"], "start" | "end">, channel: ChannelFilter) {
  return source.settlements.filter((row) => row.date >= window.start && row.date <= window.end && (channel === "all" || row.channel === channel)).map((row) => {
    const basis = settlementBasis(source.entries, row);
    const expected = basis.lineCount === 0 || basis.invalidDate ? null : basis.expected;
    const difference = row.received === null || expected === null ? null : row.received - expected;
    const status: "unmatched" | "pending" | "matched" | "difference" = expected === null ? "unmatched" : difference === null ? "pending" : difference === 0 ? "matched" : "difference";
    return { ...row, key: `${row.channel}:${row.id}`, basis, expected, difference, status };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export type Assumptions = { priceChange: number; elasticity: number; advertisingChange: number; addedStock: number; applyStockLimit: boolean };
export function simulate(product: ProductResult, input: Assumptions) {
  const priceFactor = 1 + input.priceChange / 100;
  const demand = Math.max(0, Math.round(product.units * (1 + input.elasticity * input.priceChange / 100)));
  const available = (product.onHand ?? 0) + input.addedStock;
  const sold = input.applyStockLimit && product.onHand !== undefined ? Math.min(demand, available) : demand;
  const volumeFactor = product.units > 0 ? sold / product.units : 1;
  const gross = Math.round(product.gross * priceFactor * volumeFactor);
  const refunds = Math.round(product.refunds * priceFactor * volumeFactor);
  const fees = Math.round(product.fees * priceFactor * volumeFactor);
  const taxes = Math.round(product.taxes * priceFactor * volumeFactor);
  const cogs = Math.round(product.cogs * volumeFactor);
  const shipping = Math.round(product.shipping * volumeFactor);
  const advertising = Math.max(0, product.advertising + input.advertisingChange);
  const netSales = gross - refunds;
  const profit = netSales - fees - taxes - cogs - shipping - advertising - product.other;
  return { gross, profit, margin: netSales > 0 ? profit / netSales * 100 : 0, demand, sold, cash: input.addedStock * (product.unitCost ?? 0) };
}

const currency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const detailedCurrency = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const integers = new Intl.NumberFormat("tr-TR");
const decimals = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const shortMonth = new Intl.DateTimeFormat("tr-TR", { month: "short", timeZone: "UTC" });

export const money = (cents: number) => currency.format(cents / 100);
export const preciseMoney = (cents: number) => detailedCurrency.format(cents / 100);
export const number = (n: number) => integers.format(n);
export const decimal = (n: number) => decimals.format(n);
export const percent = (n: number) => `%${decimal(n)}`;
export const dateLabel = (date: string, long = false) => (long ? longDate : shortDate).format(new Date(`${date}T00:00:00Z`));
export function periodLabel(start: string, end: string) {
  if (start === end) return dateLabel(end, true);
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  const from = first.getUTCFullYear() !== last.getUTCFullYear()
    ? `${dateLabel(start)} ${first.getUTCFullYear()}`
    : first.getUTCMonth() === last.getUTCMonth() ? `${first.getUTCDate()}` : dateLabel(start);
  return `${from} – ${last.getUTCDate()} ${shortMonth.format(last)} ${last.getUTCFullYear()}`;
}
