import { CsvSyntaxError, readCsv } from "../csv";
import { isLedgerDate } from "../ledger/model";
import { isSourceCurrency, type SourceCurrency } from "./money";
import { readSourcePackage, type SourceSheets } from "./input";
import { checkSourcePackage } from "./proof";
import {
  recordedSourceKinds, sourceIntakeLimits, sourceIntakeRules, sourceSheetHeaders, sourceScopeKey, SourceInputError,
  type ScopedSource, type SourceFact, type SourceKind, type SourceLocation, type SourcePackage,
} from "./model";

export const hepsiburadaTrRules = "MERIDIAN-HEPSIBURADA-TR-PREFLIGHT-1";
export type HepsiburadaTrSheets = SourceSheets & { recordControls: string };
type RowControl = {
  source: ScopedSource; kind: SourceKind; id: string; orderId: string; lineId: string; on: string;
  currency: SourceCurrency; minor: bigint; location: SourceLocation;
};
type RowIssue = { code: string; source: number; location: SourceLocation; kind: SourceKind; currency: SourceCurrency };

const alias = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
const externalId = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,159}$/;
const minorAmount = /^(?:0|-?[1-9][0-9]{0,28})$/;
const maxIssues = 80;
const die = (code: string, location: SourceLocation, field?: string): never => {
  throw new SourceInputError(code, { ...location, ...(field ? { field } : {}) });
};

/** Restrict the shared normalized package to one synthetic-ready Hepsiburada TR/TRY source. */
export function readHepsiburadaTrPackage(sheets: HepsiburadaTrSheets): SourcePackage {
  if (sheets.paymentOrders !== undefined) throw new SourceInputError("hepsiburada_payment_order_unsupported", { sheet: "payment-orders" });
  const pack = readSourcePackage(sheets);
  if (pack.sources.length !== 1) throw new SourceInputError("hepsiburada_scope_count", { sheet: "sources" });
  const source = pack.sources[0];
  if (source.target !== "hepsiburada" || source.market !== "TR") {
    throw new SourceInputError("hepsiburada_scope_mismatch", { sheet: "sources", row: source.position + 1 });
  }
  const nonTry = pack.facts.find((fact) => fact.money.currency !== "TRY");
  if (nonTry) throw new SourceInputError("hepsiburada_currency_mismatch", { ...nonTry.location, field: "currency" });
  return pack;
}

function readRowControls(raw: string, pack: SourcePackage): RowControl[] {
  const sheet = "record-controls" as const;
  let rows;
  try { rows = readCsv(raw, { maxBytes: sourceIntakeLimits.fileBytes, maxRecords: sourceIntakeLimits.records }); }
  catch (error) { return die("invalid_csv", { sheet, ...(error instanceof CsvSyntaxError ? { row: error.record } : {}) }); }
  const header = sourceSheetHeaders[sheet];
  if (rows[0]?.length !== header.length || header.some((field, index) => rows[0][index] !== field)) {
    return die("invalid_header", { sheet, row: 1 });
  }
  const byRef = new Map(pack.sources.map((source) => [source.ref, source]));
  return rows.slice(1).map((cells, index) => {
    const location = { sheet, row: index + 2 };
    if (cells.length !== header.length) return die("wrong_columns", location);
    const [ref, rawKind, id, orderId, lineId, on, currency, rawMinor, controlRef] = cells;
    const source = byRef.get(ref) ?? die("unknown_source", location, "source_ref");
    const kind = recordedSourceKinds.find((candidate) => candidate === rawKind);
    if (!kind) return die("invalid_kind", location, "kind");
    if (kind === "order_line" ? id !== "" : !externalId.test(id)) return die("invalid_reference", location, "record_id");
    const linked = Boolean(orderId || lineId);
    if ((linked || kind === "order_line" || kind === "refund") && (!externalId.test(orderId) || !externalId.test(lineId) || kind === "statement")) {
      return die("invalid_order_line_reference", location);
    }
    if (!isLedgerDate(on)) return die("invalid_date", location, "effective_on");
    if (!isSourceCurrency(currency)) return die("unknown_currency", location, "currency");
    if (!minorAmount.test(rawMinor)) return die("invalid_minor_total", location, "amount_minor");
    if (!alias.test(controlRef)) return die("invalid_reference", location, "control_ref");
    return { source, kind, id, orderId, lineId, on, currency, minor: BigInt(rawMinor), location };
  });
}

function identityKey(source: ScopedSource, kind: SourceKind, id: string, orderId: string, lineId: string) {
  return kind === "order_line" ? JSON.stringify([sourceScopeKey(source), "order_line", orderId, lineId]) :
    JSON.stringify([sourceScopeKey(source), kind, id]);
}

function compareRowControls(pack: SourcePackage, controls: RowControl[]) {
  const facts = new Map<string, SourceFact>();
  for (const fact of pack.facts) {
    const key = identityKey(fact.source, fact.kind, fact.id, fact.orderId, fact.lineId);
    if (!facts.has(key)) facts.set(key, fact);
  }
  const seen = new Set<string>();
  const issues: RowIssue[] = [];
  let issueCount = 0, matched = 0;
  const issue = (code: string, source: ScopedSource, kind: SourceKind, currency: SourceCurrency, location: SourceLocation) => {
    issueCount++;
    if (issues.length < maxIssues) issues.push({ code, source: source.position, kind, currency, location });
  };
  for (const control of controls) {
    const key = identityKey(control.source, control.kind, control.id, control.orderId, control.lineId);
    if (seen.has(key)) { issue("duplicate_line_control", control.source, control.kind, control.currency, control.location); continue; }
    seen.add(key);
    const fact = facts.get(key);
    if (!fact) { issue("unexpected_line_control", control.source, control.kind, control.currency, control.location); continue; }
    const mismatch = control.id !== fact.id ? "record_id" : control.orderId !== fact.orderId ? "order_id" :
      control.lineId !== fact.lineId ? "line_id" : control.on !== fact.on ? "effective_on" :
        control.currency !== fact.money.currency ? "currency" : fact.money.minor !== control.minor ? "amount_minor" : undefined;
    if (mismatch) issue("line_control_mismatch", control.source, control.kind, control.currency, { ...control.location, field: mismatch });
    else matched++;
  }
  for (const fact of facts.values()) {
    const key = identityKey(fact.source, fact.kind, fact.id, fact.orderId, fact.lineId);
    if (!seen.has(key)) issue("missing_line_control", fact.source, fact.kind, fact.money.currency, fact.location);
  }
  return { declared: controls.length, matched, issueCount, issues };
}

/** Check group controls and exact per-record pins; neither proves provider completeness or bank receipt. */
export function checkHepsiburadaTrPackage(sheets: HepsiburadaTrSheets) {
  const pack = readHepsiburadaTrPackage(sheets);
  const aggregate = checkSourcePackage(pack);
  const row = compareRowControls(pack, readRowControls(sheets.recordControls, pack));
  const issueCount = aggregate.issueCount + row.issueCount;
  return {
    ...aggregate,
    profile: hepsiburadaTrRules,
    status: issueCount ? "blocked" as const : "source_check_pass" as const,
    totals: issueCount ? null : aggregate.totals,
    lineControls: { declared: row.declared, matched: row.matched },
    issueCount,
    issues: [...aggregate.issues, ...row.issues].slice(0, maxIssues),
  } as const;
}
