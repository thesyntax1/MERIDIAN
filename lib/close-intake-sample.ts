import { payoutAfterImport, type IntakePreview } from "./close-intake";
import { recoveryCases } from "./command/recovery";
import { CommandError, type ReviewScope } from "./command/model";
import { buildPayoutComparison, payoutComparisonCsv, payoutComparisonPage, type PayoutComparisonPick, type PayoutComparisonTransport } from "./command/payout-comparison";
import { mergeLedger, openBook, type LedgerBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { groupKey, LedgerError, ledgerKinds, type LedgerFile, type LedgerKind, type StoredRow } from "./ledger/model";
import { sampleFiles } from "./ledger/sample";

const statement = sampleFiles.find((file) => file.kind === "statement")!;
export const closeSample = { ...statement, name: "synthetic-trendyol-statement.csv" };
export const closeSampleWithIssue = { ...statement, name: "synthetic-trendyol-needs-fix.csv", csv: statement.csv.replace("R-01,-152.25", 'R-01,"-152,25"') };
export const closeSampleDay = "2026-11-18";
const sampleText = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n|\r/g, "\n").replace(/\n$/, "");
export const allowedCloseSample = (csv: string) => [closeSample, closeSampleWithIssue].some((file) => sampleText(file.csv) === sampleText(csv));
const context = readLedgerPackage(sampleFiles.filter((file) => file.kind !== "statement"), closeSampleDay).rows;

export function buildCloseSample(files: LedgerFile[]) {
  if (files.length !== 1 || files[0].kind !== "statement" || !allowedCloseSample(files[0].csv)) throw new LedgerError("file", "Use the supplied synthetic statement.");
  const { rows } = readLedgerPackage(files, closeSampleDay);
  const { book: staged, added, duplicates } = mergeLedger(context, rows);
  const book = openBook(staged.rows.map((row) => ({ ...row, version: 1 })));
  const cases = recoveryCases(book, 1, closeSampleDay);
  const touched = new Set(rows.flatMap(({ event }) => event.kind === "statement" ? [groupKey(event.channel, event.batchId)] : []));
  const affected = cases.items.filter((item) => touched.has(groupKey(item.channel, item.id)));
  const payout = payoutAfterImport(affected, added.length, 1, closeSampleDay);
  const entry = payout ? cases.entries.get(payout.key) : undefined;
  const byKind = Object.fromEntries(ledgerKinds.map((kind) => [kind, kind === "statement" ? added.length : 0])) as Record<LedgerKind, number>;
  const proof: IntakePreview = { baseVersion: 0, digest: "synthetic-close-only", added: added.length, duplicates, afterEvents: book.rows.length, affectedCount: touched.size, byKind, payout };
  return { proof, book, entry };
}

export const closeSampleNextVersion = 2;

/** Branch from the applied sample, retaining the exact uploaded fixture's local record origins. */
export function closeSampleComparison(book: LedgerBook<StoredRow>, baseline: ReviewScope): PayoutComparisonTransport {
  const addendum = readLedgerPackage([{ kind: "transfer", name: "synthetic-close-bank-addendum.csv",
    csv: `event_id,date,channel,batch_id,amount\nCLOSE-SAMPLE-BANK-ADD,${closeSampleDay},Trendyol,TY-1114-A,4.00\n` }], closeSampleDay).rows;
  const { added } = mergeLedger(book.rows, addendum);
  const later = openBook([...book.rows, ...added.map((row) => ({ ...row, version: closeSampleNextVersion }))]);
  function compare(pick: PayoutComparisonPick, signal: AbortSignal) {
    signal.throwIfAborted();
    if (pick.key !== baseline.key || pick.before !== baseline.version || pick.after !== closeSampleNextVersion || pick.to !== baseline.to) {
      throw new CommandError("This practice comparison uses the applied payout at the fixed date.", 404);
    }
    return buildPayoutComparison(later, pick);
  }
  return {
    read: async (pick, signal) => payoutComparisonPage(compare(pick, signal), pick.page),
    csv: async (pick, signal) => payoutComparisonCsv(compare(pick, signal), "synthetic"),
  };
}
