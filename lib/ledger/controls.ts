import { channels, type Channel } from "../commerce";
import type { LedgerBook } from "./book";
import { groupKey, identifierPattern, isLedgerDate, LedgerError, ledgerRules, type LedgerRange } from "./model";
import { calculateProfit } from "./profit";
import { batchStatuses, reconcileLedger, type BatchStatus } from "./reconcile";

const profitFields = ["orders", "gross", "discounts", "refunds", "netSales", "expenses", "result", "missingCostLines"] as const;
const moneyFields = ["expected", "posted", "bank", "platformDelta", "bankDelta"] as const;
type ProfitChecks = Record<Exclude<(typeof profitFields)[number], "result">, number> & { result: number | null };
type BatchChecks = Record<(typeof moneyFields)[number], number | null> & { status: BatchStatus };
export type LedgerControls = LedgerRange & { channel: Channel; profit: ProfitChecks; bankInPeriod: number | null; openCredits: number; openDebits: number; batches: Record<string, BatchChecks> };
type Value = number | string | null;
type Mismatch = { field: string; expected: Value; actual: Value };

function invalid(field: string): never { throw new LedgerError("controls", `Kontrol alanı eksik veya geçersiz: ${field}`); }
function object(input: unknown, field: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid(field);
  return input as Record<string, unknown>;
}
function exactFields(record: Record<string, unknown>, fields: readonly string[], field: string) {
  for (const k of fields) if (!Object.hasOwn(record, k)) invalid(`${field}.${k}`);
  for (const k of Object.keys(record)) if (!fields.includes(k)) invalid(`${field}.${k}`);
}
function integer(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return invalid(field);
  return value;
}
const nullable = (value: unknown, field: string) => value === null ? null : integer(value, field);

export function readControls(value: unknown): LedgerControls {
  const input = object(value, "controls");
  exactFields(input, ["channel", "from", "to", "profit", "bankInPeriod", "openCredits", "openDebits", "batches"], "controls");
  const { from, to, channel } = input;
  if (typeof from !== "string" || typeof to !== "string" || !isLedgerDate(from) || !isLedgerDate(to) || from > to) return invalid("from / to");
  if (!channels.includes(channel as Channel)) return invalid("channel");
  const profit = object(input.profit, "profit");
  exactFields(profit, profitFields, "profit");
  const profitValues = Object.fromEntries(profitFields.map((field) => [field, field === "result" ? nullable(profit[field], `profit.${field}`) : integer(profit[field], `profit.${field}`)])) as ProfitChecks;
  const batches = Object.fromEntries(Object.entries(object(input.batches, "batches")).map(([id, value]) => {
    if (!identifierPattern.test(id)) return invalid(`batches.${id}`);
    const record = object(value, `batches.${id}`);
    exactFields(record, [...moneyFields, "status"], `batches.${id}`);
    const status = record.status as BatchStatus;
    if (!batchStatuses.includes(status)) return invalid(`batches.${id}.status`);
    return [id, { ...Object.fromEntries(moneyFields.map((field) => [field, nullable(record[field], `batches.${id}.${field}`)])), status } as BatchChecks];
  }));
  return { from, to, channel: channel as Channel, profit: profitValues, bankInPeriod: nullable(input.bankInPeriod, "bankInPeriod"), openCredits: integer(input.openCredits, "openCredits"), openDebits: integer(input.openDebits, "openDebits"), batches };
}

export function compareControls(book: LedgerBook, control: LedgerControls) {
  const profit = calculateProfit(book, control, control.channel).totals;
  const cash = reconcileLedger(book, control, control.channel);
  const differences: Mismatch[] = [];
  let compared = 0;
  function compare(field: string, expected: Value, actual: Value) {
    compared++;
    if (expected !== actual) differences.push({ field, expected, actual });
  }
  for (const key of profitFields) compare(`profit.${key}`, control.profit[key], profit[key]);
  for (const key of ["bankInPeriod", "openCredits", "openDebits"] as const) compare(key, control[key], cash.totals[key]);
  for (const [id, reference] of Object.entries(control.batches)) {
    const actual = cash.batches.get(groupKey(control.channel, id))?.summary;
    if (!actual) { compare(`batches.${id}`, "present", null); continue; }
    for (const key of [...moneyFields, "status"] as const) compare(`batches.${id}.${key}`, reference[key], actual[key]);
  }
  for (const { summary } of cash.batches.values()) if (!Object.hasOwn(control.batches, summary.id)) compare(`batches.${summary.id}`, null, "unexpected");
  return { ok: !differences.length, rules: ledgerRules, compared, eventCount: book.rows.length, channel: control.channel, from: control.from, to: control.to, differences };
}
