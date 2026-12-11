import { CsvSyntaxError, readCsv } from "../csv";
import { isLedgerDate } from "../ledger/model";
import { isTrendyolId, readTrendyolPaidOrder } from "../ledger/trendyol";
import { platformTargets } from "../platform-targets";
import { isSourceCurrency, parseSourceMoney } from "./money";
import {
  recordedSourceKinds, sourceIntakeLimits, sourceKinds, sourceScopeKey, sourceSheetHeaders, SourceInputError,
  type ScopedSource, type SourceControl, type SourceFact, type SourceKind, type SourceLocation, type SourcePackage, type SourceSheet,
} from "./model";

const alias = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
// Preserve opaque external IDs (including Shopify-style GIDs) as text. Never dereference them as URLs.
const externalId = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/;
const paymentPage = /^payment-order(?:-[A-Za-z0-9_-]{1,40})?\.json$/;
const die = (code: string, location: SourceLocation, field?: string): never => {
  throw new SourceInputError(code, { ...location, ...(field ? { field } : {}) });
};
const targetProfiles = new Map(platformTargets.map((target) => [target.id as string, target]));

function lines(text: string, sheet: SourceSheet, maxRecords: number) {
  const header: readonly string[] = sourceSheetHeaders[sheet];
  let rows;
  try { rows = readCsv(text, { maxBytes: sourceIntakeLimits.fileBytes, maxRecords }); }
  catch (e) { return die("invalid_csv", { sheet, ...(e instanceof CsvSyntaxError ? { row: e.record } : {}) }); }
  if (rows[0]?.length !== header.length || header.some((field, index) => rows[0][index] !== field)) return die("invalid_header", { sheet, row: 1 });
  return rows.slice(1).map((cells, index) => {
    const location = { sheet, row: index + 2 };
    if (cells.length !== header.length) return die("wrong_columns", location);
    return { cells, location };
  });
}

function readScopes(raw: string): ScopedSource[] {
  const seenRefs = new Set<string>(), seenAccounts = new Set<string>(), seenScopes = new Set<string>();
  const sources = lines(raw, "sources", sourceIntakeLimits.scopes).map(({ cells: [ref, workspace, store, target, market, account], location }, i) => {
    if (!alias.test(ref)) return die("invalid_reference", location, "source_ref");
    if (!alias.test(workspace)) return die("invalid_reference", location, "workspace_id");
    if (!alias.test(store)) return die("invalid_reference", location, "store_id");
    if (!externalId.test(account)) return die("invalid_reference", location, "account_id");
    const profile = targetProfiles.get(target);
    if (!profile) return die("unknown_target", location, "target");
    if (!/^[A-Z]{2}$/.test(market) || (profile.marketScope === "tr" && market !== "TR") || (profile.marketScope === "outside-tr" && market === "TR")) {
      return die("market_mismatch", location, "market");
    }
    const scope = { ref, workspace, store, target: profile.id, market, account, position: i + 1 };
    const key = sourceScopeKey(scope), accountKey = JSON.stringify([workspace, profile.provider, market, account]);
    if (seenRefs.has(ref) || seenScopes.has(key) || seenAccounts.has(accountKey)) return die("duplicate_source_binding", location);
    seenRefs.add(ref); seenScopes.add(key); seenAccounts.add(accountKey);
    return scope;
  });
  if (!sources.length) return die("empty_sources", { sheet: "sources" });
  if (sources.some((s) => s.workspace !== sources[0].workspace)) return die("mixed_workspaces", { sheet: "sources" });
  return sources;
}

function findScope(byRef: ReadonlyMap<string, ScopedSource>, ref: string, location: SourceLocation) {
  return byRef.get(ref) ?? die("unknown_source", location, "source_ref");
}

function readFacts(raw: string, byRef: ReadonlyMap<string, ScopedSource>): SourceFact[] {
  return lines(raw, "records", sourceIntakeLimits.records).map(({ cells: [ref, rawKind, id, orderId, lineId, on, currency, amount], location }) => {
    const source = findScope(byRef, ref, location);
    const kind = recordedSourceKinds.find((k) => k === rawKind);
    if (!kind) return die("invalid_kind", location, "kind");
    if (kind === "order_line" ? id !== "" : !externalId.test(id)) return die("invalid_reference", location, "record_id");
    const linked = Boolean(orderId || lineId);
    if ((linked || kind === "order_line" || kind === "refund") && (!externalId.test(orderId) || !externalId.test(lineId) || kind === "statement")) {
      return die("invalid_order_line_reference", location);
    }
    if (!isLedgerDate(on)) return die("invalid_date", location, "effective_on");
    if (!isSourceCurrency(currency)) return die("unknown_currency", location, "currency");
    const money = parseSourceMoney(currency, amount);
    if (!money || ((kind === "order_line" || kind === "refund") && money.canonical.startsWith("-"))) return die("invalid_amount", location, "amount");
    return { source, kind, id, orderId, lineId, on, money, location };
  });
}

function readControls(raw: string, byRef: ReadonlyMap<string, ScopedSource>): SourceControl[] {
  return lines(raw, "controls", sourceIntakeLimits.controls).map(({ cells: [ref, kind, currency, count, total, controlRef], location }) => {
    const source = findScope(byRef, ref, location);
    if (!(sourceKinds as readonly string[]).includes(kind)) return die("invalid_kind", location, "kind");
    if (!isSourceCurrency(currency)) return die("unknown_currency", location, "currency");
    if (!/^[1-9][0-9]{0,3}$/.test(count) || Number(count) > sourceIntakeLimits.records) return die("invalid_record_count", location, "record_count");
    if (!/^(?:0|-?[1-9][0-9]{0,28})$/.test(total)) return die("invalid_minor_total", location, "total_minor");
    if (!alias.test(controlRef)) return die("invalid_reference", location, "control_ref");
    return { source, kind: kind as SourceKind, currency, records: Number(count), minor: BigInt(total), location };
  });
}

type Selection = { ref: string; id: string; file: string; location: SourceLocation };
function readSelections(raw: string): Selection[] {
  return lines(raw, "payment-orders", sourceIntakeLimits.selections).map(({ cells: [ref, id, file], location }) => {
    if (!alias.test(ref)) return die("invalid_reference", location, "source_ref");
    if (!isTrendyolId(id)) return die("invalid_reference", location, "payment_id");
    if (!paymentPage.test(file)) return die("invalid_page_file", location, "page_file");
    return { ref, id, file, location };
  });
}

export type SourceSheets = { sources: string; records: string; controls: string; paymentOrders?: string };
export function sourcePaymentPages(sheets: SourceSheets) {
  return sheets.paymentOrders === undefined ? [] : [...new Set(readSelections(sheets.paymentOrders).map(({ file }) => file))].sort();
}

function paidFact(selection: Selection, byRef: ReadonlyMap<string, ScopedSource>, pages: ReadonlyMap<string, string>): SourceFact {
  const { ref, location, id, file } = selection;
  const source = findScope(byRef, ref, location);
  if (source.target !== "trendyol-tr" || !isTrendyolId(source.account)) return die("payment_order_scope", location);
  const page = pages.get(file);
  if (page === undefined) return die("missing_payment_page", location, "page_file");
  let paid;
  try { paid = readTrendyolPaidOrder(page, source.account, id); }
  catch { return die("payment_order_invalid", location); }
  const minor = BigInt(paid.amount), amount = `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;
  return { source, kind: "payment_order", id, orderId: "", lineId: "", on: paid.payoutDate, money: parseSourceMoney("TRY", amount)!, location };
}

/** Offline, normalized sources only. A selected Trendyol page adds a platform notice, not statement or bank evidence. */
export function readSourcePackage(sheets: SourceSheets, pages: ReadonlyMap<string, string> = new Map()): SourcePackage {
  const sources = readScopes(sheets.sources), byRef = new Map(sources.map((s) => [s.ref, s]));
  const facts = readFacts(sheets.records, byRef);
  const picks = sheets.paymentOrders === undefined ? [] : readSelections(sheets.paymentOrders);
  if (facts.length + picks.length < 1 || facts.length + picks.length > sourceIntakeLimits.records) return die("record_limit", { sheet: "records" });
  const controls = readControls(sheets.controls, byRef);
  return { sources, facts: [...facts, ...picks.map((pick) => paidFact(pick, byRef, pages))], controls };
}
