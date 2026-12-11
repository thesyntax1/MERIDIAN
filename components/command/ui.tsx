"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Page } from "@/lib/ledger/contracts";
import type { TaskSource } from "@/lib/command/model";

export function Pager({ view, change, label, busy = false }: { view: Page<unknown>; change: (n: number) => void; label: string; busy?: boolean }) {
  if (view.pages < 2) return null;
  return <nav className="sig-pager" aria-label={label}><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy || view.page <= 1} onClick={() => change(view.page - 1)}><ArrowLeft size={14} aria-hidden="true" /> Previous</button><span>Page {view.page} of {view.pages}</span><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy || view.page >= view.pages} onClick={() => change(view.page + 1)}>Next <ArrowRight size={14} aria-hidden="true" /></button></nav>;
}
export function sourceHref(source: TaskSource, owner?: string) {
  if (source.type === "stock") {
    if (owner && !source.plan) return null;
    const q = new URLSearchParams({ sku: source.sku, ...(owner ? { workspace: owner, plan: source.plan! } : { demo: "1" }) });
    return `/stok-planlayici?${q}`;
  }
  if (source.type === "purchase" && owner) return `/tedarik-defteri?${new URLSearchParams({ workspace: owner, order: source.order, revision: String(source.revision), sku: source.sku })}`;
  if (source.type === "cost") return `/finans-defteri?${new URLSearchParams({ ...(owner ? { workspace: owner } : { demo: "1" }), version: String(source.version), from: source.from, to: source.to, channel: source.channel, sku: source.sku, tab: "profit" })}`;
  return null;
}
export function downloadText(name: string, text: string, type = "text/plain;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a"); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5_000);
}
export const saveBrief = downloadText;
export const err = (error: unknown) => error instanceof Error ? error.message : "Could not complete that update. Try again.";
