import { analysisContext, analysisInvalid, analysisOptions, analysisTools, type AnalysisTool } from "../../lib/analysis/query";
import { analysisResult } from "../../lib/analysis/report";
import type { VersionReceipt } from "../../lib/analysis/versions";
import type { ImportReceipt } from "../../lib/ledger/model";
import { orderVersion } from "../../lib/ledger/orders";
import { recordedImpact } from "../../lib/ledger/profit";
import { istanbulDay } from "../../lib/purchases/model";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, ledgerHistory, validatedBook } from "./store";

function receiptView(receipt?: ImportReceipt | null): VersionReceipt | null {
  if (!receipt) return null;
  const { version, createdAt, count, files } = receipt;
  return { version, createdAt, count, files: files.map(({ kind, name, count }) => ({ kind, name, count })) };
}
export async function readAnalysis(db: Database, identity: SessionIdentity, search: URLSearchParams) {
  const tool = search.get("view") as AnalysisTool;
  if (search.getAll("view").length !== 1 || !analysisTools.includes(tool)) return analysisInvalid("Geçerli bir analiz aracı seçin.");
  const params = new URLSearchParams(search); params.delete("view");
  const opts = analysisOptions(tool, params);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity), version = orderVersion(opts.scope?.version ?? null, head);
    const book = await validatedBook(tx, identity, version);
    const last = book.rows.at(-1)?.event.date ?? istanbulDay();
    // A newer statement or transfer must not silently move a default profit/cohort window.
    const lastRelevant = book.rows.findLast(({ event }) => tool === "returns" ? event.kind === "sale" || event.kind === "refund" : recordedImpact(event) !== null)?.event.date;
    const context = analysisContext(opts, head, book.rows[0]?.event.date ?? last, last, lastRelevant ?? last);
    const receipts = tool === "versions" && version ? await ledgerHistory(tx, identity, version, context.base) : null;
    return analysisResult(book, context, opts, { workspace: identity.workspace.id }, {
      before: receiptView(receipts?.selectedReceipt), after: receiptView(receipts?.history.find((r) => r.version === version)),
    });
  });
}
