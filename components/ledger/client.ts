import type { Channel } from "@/lib/commerce";
import { openBook } from "@/lib/ledger/book";
import type { LedgerEvidence, LedgerImportResult, LedgerPreview, LedgerScope, LedgerView } from "@/lib/ledger/contracts";
import { batchEvidence } from "@/lib/ledger/evidence";
import { batchCsv, evidenceCsv, openCsv, profitCsv } from "@/lib/ledger/export";
import { readLedgerPackage } from "@/lib/ledger/input";
import { groupKey, type LedgerFile } from "@/lib/ledger/model";
import { calculateProfit } from "@/lib/ledger/profit";
import { reconcileLedger, type BatchStatus } from "@/lib/ledger/reconcile";
import { sampleFiles } from "@/lib/ledger/sample";
import { makeLedgerEvidence, makeLedgerView } from "@/lib/ledger/view";

export type LedgerQuery = Partial<LedgerScope> & { status?: BatchStatus | "all"; sku?: string; batchPage?: number; skuPage?: number; skuRecordPage?: number; openPage?: number };
export type BatchQuery = LedgerScope & { batch: string; batchChannel: Channel; sourcePage?: number; recordPage?: number };
export type ExportQuery = LedgerScope & { report: "batches" | "open" | "evidence" | "profit"; status?: BatchStatus | "all"; batch?: string; batchChannel?: Channel };
export type LedgerClient = {
  view(query: LedgerQuery, signal: AbortSignal): Promise<LedgerView>;
  evidence(query: BatchQuery, signal: AbortSignal): Promise<LedgerEvidence>;
  export(query: ExportQuery, signal: AbortSignal): Promise<Blob>;
  preview?(files: LedgerFile[], signal: AbortSignal): Promise<LedgerPreview>;
  save?(files: LedgerFile[], preview: LedgerPreview, signal: AbortSignal): Promise<LedgerImportResult>;
};
export const exportName = ({ report, version, to }: ExportQuery) => `meridian-${report}-v${version}-${to}.csv`;

export class LedgerRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "LedgerRequestError"; }
}

export function privateClient(workspace: string, expire: (id: string) => void): LedgerClient {
  async function request(path: string, signal: AbortSignal, body?: unknown, query?: LedgerQuery | BatchQuery | ExportQuery) {
    const params = new URLSearchParams(Object.entries(query ?? {}).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));
    const response = await fetch(`/api/workspace/ledger${path}${params.size ? `?${params}` : ""}`, {
      signal, cache: "no-store", headers: { "X-Meridian-Workspace": workspace, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      if (response.status === 401 && !signal.aborted) expire(workspace);
      const data = await response.json().catch(() => null);
      throw new LedgerRequestError(response.status, typeof data?.error === "string" ? data.error : "Finans defterine ulaşılamadı.");
    }
    return response;
  }
  return {
    view: async (query, signal) => (await request("", signal, undefined, query)).json(),
    evidence: async (query, signal) => (await request("/evidence", signal, undefined, query)).json(),
    export: async (query, signal) => (await request("/export", signal, undefined, query)).blob(),
    preview: async (files, signal) => (await request("/preview", signal, { files })).json(),
    save: async (files, { baseVersion, digest }, signal) => (await request("/import", signal, { files, baseVersion, digest })).json(),
  };
}

export function exampleClient(): LedgerClient {
  const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
  const bounds = { from: book.rows[0].event.date, to: book.rows[book.rows.length - 1].event.date };
  const evidenceBatch = (scope: LedgerScope, channel: Channel, batch: string) => {
    const found = reconcileLedger(book, scope, scope.channel).batches.get(groupKey(channel, batch));
    if (!found) throw new Error("Örnek hakediş seçili kesimde yok.");
    return found;
  };
  return {
    view: async ({ channel = "all", from = bounds.from, to = bounds.to, status = "all", sku, batchPage = 1, openPage = 1, skuPage = 1, skuRecordPage = 1 }) =>
      makeLedgerView(book, { version: 1, from, to, channel }, { head: 1, bounds, status, sku, batchPage, openPage, skuPage, skuRecordPage, history: [], selectedReceipt: null }),
    evidence: async (query) => makeLedgerEvidence(book, query, evidenceBatch(query, query.batchChannel, query.batch), query.sourcePage ?? 1, query.recordPage ?? 1),
    export: async (query) => {
      let text: string;
      if (query.report === "profit") text = profitCsv(query, calculateProfit(book, query, query.channel));
      else if (query.report === "evidence" && query.batchChannel && query.batch) {
        const batch = evidenceBatch(query, query.batchChannel, query.batch);
        text = evidenceCsv(query, batch, batchEvidence(book, batch, query.to));
      } else {
        const { batches, open } = reconcileLedger(book, query, query.channel);
        text = query.report === "open" ? openCsv(query, open) : batchCsv(query, [...batches.values()].map(({ summary }) => summary).filter((b) => !query.status || query.status === "all" || b.status === query.status));
      }
      return new Blob([text], { type: "text/csv;charset=utf-8" });
    },
  };
}
