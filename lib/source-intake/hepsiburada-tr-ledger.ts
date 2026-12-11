import { createHash } from "node:crypto";
import { CsvSyntaxError, csvLimit, readCsv } from "../csv";
import { eventIdentity, openBook } from "../ledger/book";
import { compareControls, readControls } from "../ledger/controls";
import { ledgerNames, readLedgerPackage } from "../ledger/input";
import {
  compareText, eventKey, expectedKinds, identifierPattern, isLedgerDate, ledgerKinds, ledgerRules, LedgerError,
  type ExpectedKind, type InputRow, type LedgerEvent, type LedgerFile, type LedgerKind,
} from "../ledger/model";
import { calculateProfit } from "../ledger/profit";
import { reconcileLedger } from "../ledger/reconcile";

export const hepsiburadaLedgerRules = "MERIDIAN-HEPSIBURADA-TR-PAYOUT-PREFLIGHT-1";
export const hepsiburadaLedgerRecordControlFile = "record-controls.csv";
export const hepsiburadaLedgerControlHeader = [
  "source_ref", "source_file", "kind", "record_id", "order_id", "line_id", "effective_on", "currency",
  "amount_minor", "batch_id", "source_kind", "source_id", "event_sha256", "control_ref",
] as const;

const sourceRef = "HB-SYNTH";
const recordLimit = 8_000;
const maxIssues = 80;
const integerText = /^(?:0|-?[1-9][0-9]{0,28})$/;
const sha256Text = /^[0-9a-f]{64}$/;
const issue = (code: string, file: string, row?: number, field?: string, batch?: string) => ({
  code, location: { file, ...(row === undefined ? {} : { row }), ...(field ? { field } : {}) }, ...(batch ? { batch } : {}),
});

type RecordPin = {
  sourceRef: string; sourceFile: string; kind: LedgerKind; id: string; orderId: string; lineId: string; on: string;
  currency: string; amountMinor: bigint; batchId: string; sourceKind: ExpectedKind | ""; sourceId: string;
  eventSha256: string; controlRef: string; row: number;
};
type ExpectedPin = Omit<RecordPin, "amountMinor" | "row" | "controlRef"> & { amountMinor: bigint; origin: InputRow["origin"] };
type PinIssue = ReturnType<typeof issue>;

function readRecordPins(raw: string): RecordPin[] {
  let rows: string[][];
  try { rows = readCsv(raw, { maxBytes: csvLimit, maxRecords: recordLimit }); }
  catch (error) {
    throw new LedgerError("record-controls", `record-controls.csv: ${error instanceof Error ? error.message : "CSV okunamadı."}`,
      { file: hepsiburadaLedgerRecordControlFile, ...(error instanceof CsvSyntaxError ? { row: error.record } : {}) });
  }
  if (rows[0]?.length !== hepsiburadaLedgerControlHeader.length ||
    hepsiburadaLedgerControlHeader.some((field, index) => rows[0][index] !== field)) {
    throw new LedgerError("record-control-header", "record-controls.csv: Sütun sırası şablonla aynı olmalı.", { file: hepsiburadaLedgerRecordControlFile, row: 1 });
  }
  return rows.slice(1).map((cells, index) => {
    const row = index + 2;
    if (cells.length !== hepsiburadaLedgerControlHeader.length) {
      throw new LedgerError("record-control-row", "record-controls.csv: Her satır 14 sütun içermeli.", { file: hepsiburadaLedgerRecordControlFile, row });
    }
    const [rawSource, sourceFile, rawKind, id, orderId, lineId, on, currency, rawMinor, batchId, rawSourceKind, sourceId, eventSha256, controlRef] = cells;
    const kind = ledgerKinds.find((candidate) => candidate === rawKind);
    if (!kind) throw new LedgerError("record-control-kind", "record-controls.csv: Kayıt türü geçersiz.", { file: hepsiburadaLedgerRecordControlFile, row, field: "kind" });
    if (sourceFile !== ledgerNames[kind]) throw new LedgerError("record-control-file", "record-controls.csv: Kaynak dosya türle eşleşmiyor.", { file: hepsiburadaLedgerRecordControlFile, row, field: "source_file" });
    if (!identifierPattern.test(rawSource) || !identifierPattern.test(id) || !identifierPattern.test(controlRef)) {
      throw new LedgerError("record-control-reference", "record-controls.csv: Kimlik geçersiz.", { file: hepsiburadaLedgerRecordControlFile, row });
    }
    if ((Boolean(orderId) !== Boolean(lineId)) || (orderId && (!identifierPattern.test(orderId) || !identifierPattern.test(lineId)))) {
      throw new LedgerError("record-control-link", "record-controls.csv: Sipariş ve kalem bağı birlikte dolu olmalı.", { file: hepsiburadaLedgerRecordControlFile, row });
    }
    if (currency !== "TRY") throw new LedgerError("record-control-currency", "record-controls.csv: Bu profil yalnız TRY kullanır.", { file: hepsiburadaLedgerRecordControlFile, row, field: "currency" });
    if (!integerText.test(rawMinor)) throw new LedgerError("record-control-amount", "record-controls.csv: Tutar tam sayı kuruş olmalı.", { file: hepsiburadaLedgerRecordControlFile, row, field: "amount_minor" });
    if (batchId && !identifierPattern.test(batchId)) throw new LedgerError("record-control-batch", "record-controls.csv: Hakediş kimliği geçersiz.", { file: hepsiburadaLedgerRecordControlFile, row, field: "batch_id" });
    if ((rawSourceKind && !expectedKinds.includes(rawSourceKind as ExpectedKind)) || (Boolean(rawSourceKind) !== Boolean(sourceId)) || (sourceId && !identifierPattern.test(sourceId))) {
      throw new LedgerError("record-control-source-link", "record-controls.csv: Kaynak türü ve kimliği birlikte geçerli olmalı.", { file: hepsiburadaLedgerRecordControlFile, row });
    }
    const sourceKind = rawSourceKind as ExpectedKind | "";
    if (!isLedgerDate(on)) throw new LedgerError("record-control-date", "record-controls.csv: Tarih geçersiz.", { file: hepsiburadaLedgerRecordControlFile, row, field: "effective_on" });
    if (!sha256Text.test(eventSha256)) throw new LedgerError("record-control-hash", "record-controls.csv: Olay özeti SHA-256 olmalı.", { file: hepsiburadaLedgerRecordControlFile, row, field: "event_sha256" });
    return { sourceRef: rawSource, sourceFile, kind, id, orderId, lineId, on, currency, amountMinor: BigInt(rawMinor), batchId,
      sourceKind, sourceId, eventSha256, controlRef, row };
  });
}

function linkedSource(event: LedgerEvent): { kind: ExpectedKind; id: string } | null {
  if (event.kind === "refund") return { kind: "sale", id: event.saleId };
  if (event.kind === "charge" && event.saleId) return { kind: "sale", id: event.saleId };
  if (event.kind === "allocation" || event.kind === "statement") {
    return event.sourceId && event.sourceKind ? { kind: event.sourceKind, id: event.sourceId } : null;
  }
  return null;
}

function saleAnchor(event: LedgerEvent, byKey: ReadonlyMap<string, InputRow["event"]>): Extract<LedgerEvent, { kind: "sale" }> | undefined {
  if (event.kind === "sale") return event;
  const ref = linkedSource(event);
  if (!ref) return undefined;
  const linked = byKey.get(`${ref.kind}:Hepsiburada:${ref.id}`);
  if (linked?.kind === "sale") return linked;
  if (linked?.kind === "refund" || linked?.kind === "charge") {
    const sale = byKey.get(`sale:Hepsiburada:${linked.saleId}`);
    return sale?.kind === "sale" ? sale : undefined;
  }
  return undefined;
}

function expectedPins(rows: InputRow[]): ExpectedPin[] {
  const byKey = new Map(rows.map(({ event }) => [`${event.kind}:Hepsiburada:${event.id}`, event]));
  return rows.map(({ event, origin }) => {
    const link = linkedSource(event);
    const sale = saleAnchor(event, byKey);
    const amountMinor = event.kind === "sale" ? BigInt(event.gross - event.discount) : BigInt(event.amount);
    const batchId = event.kind === "allocation" || event.kind === "statement" || event.kind === "transfer" ? event.batchId : "";
    return {
      sourceRef, sourceFile: origin.file, kind: event.kind, id: event.id,
      orderId: sale?.orderId ?? "", lineId: sale?.lineId ?? "", on: event.date, currency: "TRY", amountMinor, batchId,
      sourceKind: link?.kind ?? "", sourceId: link?.id ?? "", eventSha256: createHash("sha256").update(eventIdentity(event)).digest("hex"), origin,
    };
  });
}

const pinKey = (pin: { sourceRef: string; kind: LedgerKind; id: string }) => JSON.stringify([pin.sourceRef, pin.kind, pin.id]);
function compareRecordPins(rows: InputRow[], controls: RecordPin[]) {
  const expected = new Map(expectedPins(rows).map((pin) => [pinKey(pin), pin]));
  const seen = new Set<string>(), issues: PinIssue[] = [];
  let issueCount = 0, matched = 0;
  const report = (entry: PinIssue) => { issueCount++; if (issues.length < maxIssues) issues.push(entry); };
  for (const control of controls) {
    const key = pinKey(control), location = { file: hepsiburadaLedgerRecordControlFile, row: control.row };
    if (seen.has(key)) { report(issue("duplicate_record_control", location.file, location.row)); continue; }
    seen.add(key);
    const actual = expected.get(key);
    if (!actual) { report(issue("unexpected_record_control", location.file, location.row)); continue; }
    const pairs: [string, string | bigint, string | bigint][] = [
      ["source_ref", control.sourceRef, sourceRef], ["source_file", control.sourceFile, actual.sourceFile], ["kind", control.kind, actual.kind],
      ["record_id", control.id, actual.id], ["order_id", control.orderId, actual.orderId], ["line_id", control.lineId, actual.lineId],
      ["effective_on", control.on, actual.on], ["currency", control.currency, actual.currency], ["amount_minor", control.amountMinor, actual.amountMinor],
      ["batch_id", control.batchId, actual.batchId], ["source_kind", control.sourceKind, actual.sourceKind], ["source_id", control.sourceId, actual.sourceId],
      ["event_sha256", control.eventSha256, actual.eventSha256],
    ];
    let mismatch = false;
    for (const [field, observed, expectedValue] of pairs) if (observed !== expectedValue) {
      mismatch = true;
      report(issue("record_control_mismatch", location.file, location.row, field));
    }
    if (!mismatch) matched++;
  }
  for (const [key, pin] of expected) if (!seen.has(key)) report(issue("missing_record_control", pin.origin.file, pin.origin.row));
  return { declared: controls.length, matched, issueCount, issues };
}

export type HepsiburadaLedgerSheets = { files: LedgerFile[]; controls: unknown; recordControls: string };

type CashEvidenceEvent = Extract<LedgerEvent, { kind: "allocation" | "statement" | "transfer" }>;
const sourceLineKey = (kind?: ExpectedKind, id?: string) => JSON.stringify([kind ?? null, id ?? null]);
function localEvidenceRow(event: CashEvidenceEvent, origin: InputRow["origin"]) {
  return { id: event.id, date: event.date, amount: event.amount, file: origin.file, row: origin.row };
}

/** Offline proof over the shared TRY ledger; no raw Hepsiburada report fields or provider mappings are defined here. */
export function checkHepsiburadaLedgerPackage(sheets: HepsiburadaLedgerSheets) {
  const pack = readLedgerPackage(sheets.files);
  if (pack.files.length !== ledgerKinds.length || ledgerKinds.some((kind) => !pack.files.some((file) => file.kind === kind))) {
    throw new LedgerError("hepsiburada_ledger_kinds", "Hepsiburada örneği altı ortak defter türünü gerektirir.");
  }
  const foreign = pack.rows.find(({ event }) => event.channel !== "Hepsiburada");
  if (foreign) throw new LedgerError("hepsiburada_ledger_scope", "Bu örnek yalnız Hepsiburada kanalını içerir.", foreign.origin);
  const control = readControls(sheets.controls);
  if (control.channel !== "Hepsiburada") throw new LedgerError("hepsiburada_control_scope", "Bağımsız kontrol kanalı Hepsiburada olmalı.");
  const book = openBook(pack.rows);
  const controls = compareControls(book, control);
  const pinResult = compareRecordPins(book.rows, readRecordPins(sheets.recordControls));
  const cash = reconcileLedger(book, control, "Hepsiburada");
  const profit = calculateProfit(book, control, "Hepsiburada").totals;
  const unresolved = [...cash.batches.values()].filter(({ summary }) => summary.unresolvedLines > 0).map(({ summary }) => summary.id);
  const differences = controls.differences.map(({ field }) => ({ code: "control_mismatch", field }));
  const lineIssues = unresolved.map((batch) => ({ code: "payout_line_review", batch }));
  const issues = [...pinResult.issues, ...differences, ...lineIssues].slice(0, maxIssues);
  const blocked = pinResult.issueCount > 0 || controls.differences.length > 0 || unresolved.length > 0;
  const batches = [...cash.batches.values()].map(({ summary, lines, rows }) => {
    const recordsBySource = new Map<string, { allocationRecords: ReturnType<typeof localEvidenceRow>[]; statementRecords: ReturnType<typeof localEvidenceRow>[] }>();
    for (const row of rows) {
      if (row.event.kind !== "allocation" && row.event.kind !== "statement") continue;
      const key = sourceLineKey(row.event.sourceKind, row.event.sourceId);
      let records = recordsBySource.get(key);
      if (!records) {
        records = { allocationRecords: [], statementRecords: [] };
        recordsBySource.set(key, records);
      }
      if (row.event.kind === "allocation") records.allocationRecords.push(localEvidenceRow(row.event, row.origin));
      else records.statementRecords.push(localEvidenceRow(row.event, row.origin));
    }
    return {
      ...summary,
      sourceLines: lines.map(({ sourceKind, sourceId, expected, posted, delta, issues: lineStatus }) => {
        const source = sourceKind && sourceId ? book.byKey.get(eventKey(sourceKind, "Hepsiburada", sourceId)) : undefined;
        const records = recordsBySource.get(sourceLineKey(sourceKind, sourceId)) ?? { allocationRecords: [], statementRecords: [] };
        return {
          sourceKind: sourceKind ?? null,
          sourceId: sourceId ?? null,
          sourceRecord: source ? { file: source.origin.file, row: source.origin.row } : null,
          expected,
          posted,
          delta,
          issues: lineStatus,
          allocationRecords: records.allocationRecords,
          statementRecords: records.statementRecords,
        };
      }),
      bankMovements: rows.flatMap((row) => row.event.kind === "transfer" ? [localEvidenceRow(row.event, row.origin)] : []),
    };
  }).sort((a, b) => compareText(a.id, b.id));
  return {
    rules: hepsiburadaLedgerRules,
    ledgerRules,
    status: blocked ? "blocked" as const : "source_check_pass" as const,
    authorizesIntake: false,
    authorizesDelivery: false,
    authorizesBankAcceptance: false,
    source: { ref: sourceRef, target: "hepsiburada", market: "TR", currency: "TRY" },
    records: { declared: pinResult.declared, matched: pinResult.matched },
    controls: { declared: controls.compared, matched: controls.compared - controls.differences.length },
    totals: blocked ? null : { profit, bankInPeriod: cash.totals.bankInPeriod, openCredits: cash.totals.openCredits, openDebits: cash.totals.openDebits },
    batches: blocked ? null : batches,
    issues,
  };
}
