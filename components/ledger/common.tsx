"use client";

import { useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Download } from "lucide-react";
import { preciseMoney } from "@/lib/commerce";
import type { Page } from "@/lib/ledger/contracts";
import { statusInfo } from "@/lib/ledger/presentation";
import type { BatchStatus } from "@/lib/ledger/reconcile";
import { downloadBlob } from "../workspace";
import { exportName, type ExportQuery, type LedgerClient } from "./client";

export const amount = (value: number | null) => value === null ? "—" : preciseMoney(value);
export const signed = (value: number | null) => value !== null && value > 0 ? `+${preciseMoney(value)}` : amount(value);

export function BatchBadge({ status }: { status: BatchStatus }) {
  const { title, tone } = statusInfo[status];
  return <span className={`badge badge-${tone}`}>{title}</span>;
}
export function LedgerErrorNote({ children }: { children: string }) {
  return <div role="alert" className="upload-error ledger-error"><AlertCircle size={17} /> <span>{children}</span></div>;
}
export function Pages({ result, onPage, label, busy = false }: { result: Page<unknown>; onPage: (page: number) => void; label: string; busy?: boolean }) {
  if (result.pages <= 1) return null;
  return <div className="ledger-pages" role="group" aria-label={`${label} sayfaları`}>
    <span>{result.count} kayıt · {result.page} / {result.pages}</span>
    <button className="icon-button icon-outlined" aria-label={`${label}: önceki sayfa`} type="button" disabled={busy || result.page <= 1} onClick={() => onPage(result.page - 1)}><ArrowLeft size={15} /></button>
    <button className="icon-button icon-outlined" aria-label={`${label}: sonraki sayfa`} type="button" disabled={busy || result.page >= result.pages} onClick={() => onPage(result.page + 1)}><ArrowRight size={15} /></button>
  </div>;
}
export function ExportButton({ client, query, label = "CSV indir" }: { client: LedgerClient; query: ExportQuery; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function download() {
    if (busy) return;
    const controller = new AbortController();
    task.current = controller;
    setBusy(true); setError("");
    try {
      const file = await client.export(query, controller.signal);
      if (!controller.signal.aborted) downloadBlob(exportName(query), file);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Rapor indirilemedi.");
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="ledger-export"><button type="button" className="button button-neutral button-compact" onClick={download} disabled={busy}><Download size={15} /> {busy ? "Hazırlanıyor…" : label}</button>{error && <LedgerErrorNote>{error}</LedgerErrorNote>}</div>;
}
