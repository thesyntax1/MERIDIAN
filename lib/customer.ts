import { addDays, channels, type ChannelFilter } from "./commerce";
import type { WorkspaceIdentity } from "./contracts";
import { spreadsheetText } from "./csv";
import type { LedgerBook } from "./ledger/book";
import type { LedgerScope } from "./ledger/contracts";
import { compareText, ledgerRules, type ImportReceipt, type InputRow, type LedgerKind } from "./ledger/model";
import { calculateProfit, recordedImpact } from "./ledger/profit";
import { reconcileLedger, type BatchSummary } from "./ledger/reconcile";

export const customerWindows = [7, 14, 30, 90] as const;
export type CustomerWindow = (typeof customerWindows)[number];
export const customerChannels = { all: "All channels", Trendyol: "Trendyol", Hepsiburada: "Hepsiburada", "Web mağazası": "Web store" } satisfies Record<ChannelFilter, string>;
export const customerFileLabels: Record<LedgerKind, { label: string; help: string }> = {
  sale: { label: "Sales", help: "One row per item sold. Use stable order, line and SKU references." },
  charge: { label: "Costs & fees", help: "Use cogs for product cost, with a matching sale_id and external cash source." },
  refund: { label: "Refunds", help: "Link each refund or reversal to its original sale in the same channel." },
  allocation: { label: "Payout allocations", help: "Link expected settlement amounts to sales, refunds or eligible platform charges." },
  statement: { label: "Platform statements", help: "Amounts reported by a platform, identified by payout batch." },
  transfer: { label: "Bank observations", help: "Independent observed amounts keyed by batch. No bank account numbers or statements." },
};
export const batchEnglish = {
  platform_gap: "Platform difference", bank_gap: "Bank difference", line_review: "Lines to review", missing_plan: "Expected amount missing",
  missing_statement: "Statement missing", missing_bank: "Bank evidence missing", amounts_equal: "Amounts agree",
} satisfies Record<BatchSummary["status"], string>;
export type CustomerSession = { enabled: boolean; workspace: WorkspaceIdentity | null };
export type CustomerSelection = { version?: number; days: CustomerWindow; channel: ChannelFilter };
export type CustomerSKU = { sku: string; product: string; channel: (typeof channels)[number]; units: number; result: number | null; missing: number; net: number };
export type CustomerBoard = {
  scope: LedgerScope; head: number; days: CustomerWindow; rules: string; eventsAtVersion: number;
  totals: { net: number | null; result: number | null; units: number | null; orders: number | null; costed: number; missing: number; bank: number | null };
  chart: { on: string; result: number }[]; skus: CustomerSKU[]; skuCount: number;
  batches: BatchSummary[]; batchCount: number; history: ImportReceipt[];
};

export function customerBoard(book: LedgerBook<InputRow>, options: CustomerSelection & { version: number; head: number; today: string; history: ImportReceipt[] }): CustomerBoard {
  const { version, head, today, days, channel, history } = options;
  const sameChannel = (name: string) => channel === "all" || name === channel;
  const to = book.rows.findLast(({ event }) => event.date <= today && sameChannel(event.channel))?.event.date ?? today;
  const beginning = addDays(to, 1 - days), scope: LedgerScope = { version, channel, to, from: beginning < "2000-01-01" ? "2000-01-01" : beginning };
  const { totals: p, skus } = calculateProfit(book, scope, channel), c = reconcileLedger(book, scope, channel);
  const daily = new Map<string, number>();
  for (const { event } of book.rows) if (event.date >= scope.from && event.date <= to && sameChannel(event.channel)) {
    const impact = recordedImpact(event);
    if (impact !== null) daily.set(event.date, (daily.get(event.date) ?? 0) + impact);
  }
  // Only dates with recorded activity appear; a missing day is not a zero-valued observation.
  return { scope, head, days, rules: ledgerRules, eventsAtVersion: book.rows.length,
    totals: { net: p.eventCount ? p.netSales : null, result: p.result, units: p.eventCount ? p.soldUnits : null, orders: p.eventCount ? p.orders : null,
      costed: p.costedLines, missing: p.missingCostLines, bank: c.totals.bankInPeriod },
    chart: [...daily].map(([on, result]) => ({ on, result })),
    skus: [...skus].sort((a, b) => b.netSales - a.netSales || compareText(a.sku, b.sku) || compareText(a.channel, b.channel)).slice(0, 8)
      .map((r) => ({ sku: r.sku, product: r.product, channel: r.channel, units: r.soldUnits, result: r.result, missing: r.missingCostLines, net: r.netSales })), skuCount: skus.length,
    batches: [...c.batches.values()].slice(0, 6).map(({ summary }) => summary), batchCount: c.batches.size, history };
}

const moneyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "TRY", currencyDisplay: "narrowSymbol", minimumFractionDigits: 2 });
const intFormat = new Intl.NumberFormat("en-US");
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
export const enMoney = (amount: number | null) => amount === null ? "—" : moneyFormat.format(amount / 100);
export const enInt = (value: number | null) => value === null ? "—" : intFormat.format(value);
export const enDate = (day: string) => dateFormat.format(new Date(day));

export function customerCsv(board: CustomerBoard, mode: "synthetic" | "local-test" | "private") {
  const { scope, totals: t } = board;
  const meta = [board.rules, mode, scope.version, scope.from, scope.to, scope.channel];
  const headers = ["rules", "source_mode", "version", "from", "to", "channel_filter", "section", "reference", "channel", "net_sales_try_minor", "recorded_result_try_minor", "units", "missing_cost_lines", "expected_try_minor", "statement_try_minor", "bank_try_minor", "payout_status"];
  const rows = [headers, [...meta, "summary", null, null, t.net, t.result, t.units, t.missing, null, null, t.bank, null],
    ...board.skus.map((s) => [...meta, "sku", s.sku, s.channel, s.net, s.result, s.units, s.missing, null, null, null, null]),
    ...board.batches.map((b) => [...meta, "payout", b.id, b.channel, null, null, null, null, b.expected, b.posted, b.bank, b.status])];
  return `\uFEFF${rows.map((row) => row.map((v) => typeof v === "string" ? spreadsheetText(v) : v ?? "").join(",")).join("\r\n")}\r\n`;
}
