"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, CalendarDays, Download, PackagePlus, Target, type LucideIcon } from "lucide-react";
import type { DecisionBoundary } from "@/lib/decision/location";
import { modelCsv, planFilename } from "@/lib/planning/export";
import type { BundleModel, GoalModel } from "@/lib/planning/model";
import { planHref, planTools, type PlanTool } from "@/lib/planning/query";
import { boardPath, type PlanBoard } from "@/lib/planning/report";
import { downloadBlob } from "../workspace";

export const planMeta: Record<PlanTool, { title: string; step: string; caption: string; Icon: LucideIcon }> = {
  rhythm: { title: "Satış ritmi", step: "GÜNLERİ OKU", caption: "Haftanın günlerini, kayıtlı satış ve gerçek kaynak boşluklarıyla birlikte inceleyin.", Icon: CalendarDays },
  bundle: { title: "Paket planlayıcı", step: "TEKLİFİ MODELLE", caption: "İki ürünü tek pakette modelleyin; indirim sınırını ve gerçekten ek olması gereken sipariş sayısını görün.", Icon: PackagePlus },
  goals: { title: "Hedef pusulası", step: "TEMPONU ÖLÇ", caption: "Kayıtlı net satış ve dönem sonucunu hedefe bağlayın, kalan günlerin gereken temposunu hesaplayın.", Icon: Target },
};
export type PlanBoundary = { boundary: DecisionBoundary };
export function PlanTabs({ tool, boundary, board }: PlanBoundary & { tool: PlanTool; board?: PlanBoard }) {
  return <nav className="analysis-tabs plan-tabs" aria-label="Planlama masaları">{planTools.map((k) => {
    const { title, step, Icon } = planMeta[k];
    const path = k === board?.kind ? boardPath(board) : board && k !== "goals" && board.kind !== "goals" ? { scope: board.scope } : undefined;
    return <Link key={k} href={planHref(k, boundary, path)} prefetch={false} aria-current={tool === k ? "page" : undefined}>
      <span className="analysis-tab-icon"><Icon size={18} /></span><span><small>{step}</small><strong>{title}</strong></span><ArrowUpRight size={14} />
    </Link>;
  })}</nav>;
}
export function PlanHero({ kind, badge, title, note, label, value, foot }: { kind: PlanTool; badge: string; title: string; note: string; label: string; value: ReactNode; foot: ReactNode }) {
  const Icon = planMeta[kind].Icon;
  return <section className={`plan-hero plan-hero-${kind}`} aria-label={title}>
    <div><span className="plan-kicker"><Icon size={18} /> {badge}</span><h2>{title}</h2><p>{note}</p></div>
    <div className="plan-hero-stat"><small>{label}</small><strong>{value}</strong><p>{foot}</p></div>
  </section>;
}
export function ModelDownload({ board, boundary, model }: PlanBoundary & { board: Extract<PlanBoard, { kind: "bundle" | "goals" }>; model: BundleModel | GoalModel }) {
  return <button type="button" className="button button-neutral button-compact" onClick={() => downloadBlob(planFilename(board.kind, board.scope, boundary, true), new Blob([modelCsv(board.kind, boundary, boardPath(board), model)], { type: "text/csv;charset=utf-8" }))}><Download size={15} /> Taslak CSV</button>;
}
export const weekdays = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"] as const;
export const weekdaysShort = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;
export const jumpPlan = (id: string) => {
  const el = document.getElementById(id); el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "start" });
};
