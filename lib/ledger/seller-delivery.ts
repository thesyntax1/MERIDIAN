import { readCsv } from "../csv";
import type { LedgerControls } from "./controls";
import { identifierPattern, isLedgerDate, LedgerError, ledgerRules, maxLedgerEvents } from "./model";
import { batchStatuses, type BatchSummary } from "./reconcile";

export const sellerDeliveryRule = "MERIDIAN-SELLER-DELIVERY-1";
export const sellerDeliveryCsvLimit = 16_384;

// This is the existing TRY-LEDGER-1 batch-summary contract, not an import or a provider report.
const header = ["rules", "version", "date_from", "as_of", "channel", "batch_id", "first_record_on", "last_record_on", "status", "expected_try", "statement_try", "bank_try",
  "statement_minus_expected_try", "bank_minus_statement_try", "source_issues", "allocations", "statement_rows", "bank_rows"] as const;
const money = { expected_try: "expected", statement_try: "posted", bank_try: "bank", statement_minus_expected_try: "platformDelta", bank_minus_statement_try: "bankDelta" } as const;
const counts = { source_issues: "unresolvedLines", allocations: "allocationCount", statement_rows: "statementCount", bank_rows: "transferCount" } as const;
const dates = { first_record_on: "firstDate", last_record_on: "lastDate" } as const;
const entries = <T extends Record<string, string>>(fields: T) => Object.entries(fields) as [keyof T, T[keyof T]][];

type Column = (typeof header)[number];
type Cells = Record<Column, string>;
type Issue = { code: "scope_mismatch" | "field_mismatch"; record: number; field: Column } |
  { code: "duplicate_payout" | "unexpected_payout"; record: number } | { code: "missing_payout"; caseNumber: number };

function badCsv(): never {
  throw new LedgerError("delivery_csv", "Hakediş özeti CSV biçimi geçersiz; MERIDIAN’dan indirilen dosyayı düzenlemeden kullanın.");
}
function parseRows(text: string): Cells[] {
  let parsed: string[][];
  try { parsed = readCsv(text, { maxBytes: sellerDeliveryCsvLimit, maxRecords: 32 }); }
  catch { return badCsv(); }
  const [labels, ...rows] = parsed;
  if (labels?.length !== header.length || header.some((name, i) => labels[i] !== name)) return badCsv();
  return rows.map((row) => {
    if (row.length !== header.length) return badCsv();
    return Object.fromEntries(header.map((name, i) => [name, row[i]])) as Cells;
  });
}
function cents(value: string): number | null {
  if (value === "") return null;
  if (!/^-?(?:0|[1-9]\d{0,13})\.\d{2}$/.test(value)) return badCsv();
  const result = Number(value.replace(".", ""));
  if (!Number.isSafeInteger(result) || Object.is(result, -0)) return badCsv();
  return result;
}
function count(value: string) {
  if (!/^(?:0|[1-9]\d{0,4})$/.test(value) || Number(value) > maxLedgerEvents) return badCsv();
  return Number(value);
}

/** Compare a downloaded summary only. CSV cells don't establish workspace identity or authority. */
export function compareSellerDelivery(text: string, version: number, controls: LedgerControls, summaries: readonly BatchSummary[]) {
  const byId = new Map(summaries.map((row) => [row.id, row]));
  if (!Number.isSafeInteger(version) || version < 1 || version > maxLedgerEvents || controls.channel !== "Trendyol" ||
      summaries.length !== 3 || byId.size !== 3 || Object.keys(controls.batches).length !== 3 || summaries.some((row) => !Object.hasOwn(controls.batches, row.id))) {
    throw new LedgerError("delivery_scope", "Teslim kontrolü için sabit defter sürümü ve üç doğrulanmış Trendyol hakedişi gerekli.");
  }
  const rows = parseRows(text), seen = new Set<string>(), issues: Issue[] = [];
  const scope = { rules: ledgerRules, version: String(version), date_from: controls.from, as_of: controls.to, channel: controls.channel };
  let checkedFields = 0;
  for (const [i, row] of rows.entries()) {
    const record = i + 2;
    if (!identifierPattern.test(row.batch_id) || !isLedgerDate(row.first_record_on) || !isLedgerDate(row.last_record_on) ||
        row.first_record_on > row.last_record_on || !batchStatuses.some((status) => status === row.status)) return badCsv();
    // Parse all cells, including unexpected rows. Null and an observed 0.00 are never interchangeable.
    const amounts = entries(money).map(([field, key]) => ({ field, key, value: cents(row[field]) }));
    const observations = entries(counts).map(([field, key]) => ({ field, key, value: count(row[field]) }));
    let scopeMatches = true;
    for (const [field, expected] of entries(scope)) {
      if (row[field] === expected) continue;
      scopeMatches = false;
      issues.push({ code: "scope_mismatch", record, field });
    }
    const summary = byId.get(row.batch_id);
    if (seen.has(row.batch_id)) { issues.push({ code: "duplicate_payout", record }); continue; }
    seen.add(row.batch_id);
    if (!summary) { issues.push({ code: "unexpected_payout", record }); continue; }
    if (!scopeMatches) continue;
    const expected = controls.batches[summary.id];
    const compare = (field: Column, expectedValue: string | number | null, actual: string | number | null) => {
      checkedFields++;
      if (expectedValue !== actual) issues.push({ code: "field_mismatch", record, field });
    };
    compare("status", expected.status, row.status);
    for (const { field, key, value } of amounts) compare(field, expected[key], value);
    // Dates and the number of records come from the checked source package, not from the download.
    for (const { field, key, value } of observations) compare(field, summary[key], value);
    for (const [field, key] of entries(dates)) compare(field, summary[key], row[field]);
  }
  for (const [i, row] of summaries.entries()) {
    if (!seen.has(row.id)) issues.push({ code: "missing_payout", caseNumber: i + 1 });
  }
  return { ok: issues.length === 0, ledgerVersion: version, from: controls.from, through: controls.to, checkedFields,
    payoutRows: rows.length, observedBankPayouts: summaries.filter(({ id }) => controls.batches[id].bank !== null).length,
    pendingBankPayouts: summaries.filter(({ id }) => controls.batches[id].bank === null).length, issues };
}
