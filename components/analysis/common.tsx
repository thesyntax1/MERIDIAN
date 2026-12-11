"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronDown, GitCompareArrows, Radar, Undo2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { analysisHref, type AnalysisTool } from "@/lib/analysis/query";
import type { PostedRefund } from "@/lib/analysis/returns";
import { eventName, faceAmount, type AnalysisSource } from "@/lib/analysis/source";
import type { VersionRecord } from "@/lib/analysis/versions";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import type { LedgerScope } from "@/lib/ledger/contracts";
import { chargeLabels, keyOf, type LedgerRange } from "@/lib/ledger/model";
import { ledgerHref, orderHref } from "@/lib/ledger/order-links";
import { recordedImpact } from "@/lib/ledger/profit";
import { amount, signed } from "../ledger/common";
import { TextLink } from "../ui";

export const analysisMeta: Record<AnalysisTool, { title: string; description: string; Icon: LucideIcon; mode: string }> = {
  channels: { title: "Kanal radarı", description: "Kanalların satışını, kayıtlı sonucunu ve gider farkını aynı defter kesiminde görün.", Icon: Radar, mode: "KARŞILAŞTIR" },
  returns: { title: "İade merceği", description: "İade hareketini özgün satışına bağlayın. Satış döneminin iadelerini ve o dönemde işlenen iadeleri ayrı okuyun.", Icon: Undo2, mode: "İZİNİ SÜR" },
  versions: { title: "Defter sürüm farkı", description: "Aynı tarih ve kanalda iki aktarım sürümünü karşılaştırın. Eklenen satırın tutara mı, maliyet kapsamına mı etki ettiğini görün.", Icon: GitCompareArrows, mode: "DOĞRULA" },
};
export const rangeLabel = ({ from, to }: LedgerRange) => from === to ? dateLabel(to, true) : `${dateLabel(from)} – ${dateLabel(to, true)}`;
export const stageLabels = { all: "Tüm tarihler", inside: "Dönemde", before: "Dönem öncesi", after: "Dönem sonrası" } as const;
export const stateLabels = { all: "Tümü", net: "Net iade var", reversed: "Net sıfır · ters kayıt", none: "İade kaydı yok" } as const;

export function AnalysisTabs({ active, boundary, scope, through }: { active: AnalysisTool; boundary?: DecisionBoundary; scope?: LedgerScope; through?: string }) {
  return <nav className="analysis-tabs" aria-label="Analiz araçları">
    {(Object.keys(analysisMeta) as AnalysisTool[]).map((tool) => {
      const { Icon, title, mode } = analysisMeta[tool];
      return <Link href={analysisHref(tool, boundary, { scope, through })} prefetch={false} key={tool} aria-current={tool === active ? "page" : undefined}>
        <span className="analysis-tab-icon"><Icon size={19} strokeWidth={1.8} /></span><span><small>{mode}</small><strong>{title}</strong></span><ArrowUpRight size={14} />
      </Link>;
    })}
  </nav>;
}
export function AnalysisHero({ tool, eyebrow, title, note, label, value, context, children }: { tool: AnalysisTool; eyebrow: string; title: string; note: string; label: string; value: ReactNode; context: ReactNode; children?: ReactNode }) {
  const Icon = analysisMeta[tool].Icon;
  return <section className={`analysis-hero analysis-hero-${tool}`} aria-label={title}>
    <div><span className="analysis-hero-kicker"><Icon size={17} /> {eyebrow}</span><h2>{title}</h2><p>{note}</p>{children}</div>
    <div className="analysis-hero-number"><small>{label}</small><strong>{value}</strong><p>{context}</p></div>
  </section>;
}
export function AnalysisMetric({ label, value, note, Icon, tone = "green" }: { label: string; value: ReactNode; note: ReactNode; Icon: LucideIcon; tone?: "green" | "blue" | "amber" | "plum" }) {
  return <article className={`panel analysis-metric analysis-tone-${tone}`}><div><span className="analysis-tab-icon"><Icon size={19} strokeWidth={1.8} /></span><h3>{label}</h3></div><strong>{value}</strong><p>{note}</p></article>;
}

export function AnalysisSources({ records, scope, boundary, linkReturns = true, impactLabel = "Seçili dönemin kayıtlı sonucuna etkisi", refundAmounts = false }: { records: readonly (AnalysisSource | VersionRecord | PostedRefund)[]; scope: LedgerScope; boundary: DecisionBoundary; linkReturns?: boolean; impactLabel?: string; refundAmounts?: boolean }) {
  return <ul className="analysis-sources">{records.map((record) => {
    const { row: { event: e, origin, version }, sale, impact } = record;
    const label = e.kind === "charge" ? chargeLabels[e.category] : e.kind === "refund" && e.reverses ? "İade ters kaydı" : eventName[e.kind];
    const here = { version: scope.version, channel: e.channel, from: e.date, to: e.date };
    const displayedAmount = refundAmounts && e.kind === "refund" ? faceAmount(e) : impact;
    const rows: [string, ReactNode][] = [["Kaynak", `${origin.file} · kayıt ${origin.row} · v${version}`], ["İşlem günü", dateLabel(e.date, true)],
      [e.kind === "sale" ? "İndirim sonrası tutar" : e.kind === "refund" ? "Net iadeye imzalı katkı" : "Satır tutarı", signed(faceAmount(e))], [impactLabel, signed(impact)]];
    if (e.kind === "sale") rows.splice(2, 0, ["Brüt satış / satıcı indirimi", `${amount(e.gross)} / ${amount(e.discount)}`], ["Satış adedi", number(e.units)]);
    if (e.kind === "refund") rows.push(["İade adedi (satır)", number(e.units)], ...(e.reverses ? [["Ters çevrilen kayıt", e.reverses] as [string,string]] : []));
    if (e.kind === "charge") rows.push(["Nakit kaynağı etiketi", e.cash === "platform" ? "Platform" : "Harici"]);
    if ("batchId" in e) rows.push(["Hakediş", e.batchId]);
    if ("sourceId" in e && e.sourceId) rows.push(["Kaynak olay", `${e.sourceKind} · ${e.sourceId}`]);
    if (sale && e.kind !== "sale") rows.push(["Özgün satış", `${sale.id} · ${dateLabel(sale.date, true)} · ${sale.origin.file}, kayıt ${sale.origin.row}, v${sale.version}`]);
    if (sale) rows.push(["SKU / sipariş", `${sale.sku} · ${sale.orderId}`]);
    return <li key={keyOf(e)}><details className="analysis-source"><summary>
      <div><span>{label} · {e.channel}</span><strong>{e.id}{sale ? ` · ${sale.product}` : ""}</strong><small>{dateLabel(e.date)} · {origin.file} · kayıt {origin.row}</small></div>
      <div><span className={`badge badge-${"earlierSale" in record ? record.earlierSale ? "amber" : "blue" : impact !== null ? "green" : "neutral"}`}>{"stage" in record ? stageLabels[record.stage] : "earlierSale" in record ? record.earlierSale ? "Eski satış" : "Seçili satış dönemi" : `v${version}`}</span><strong className={(displayedAmount ?? 0) < 0 ? "negative-text" : ""}>{signed(displayedAmount)}</strong></div><ChevronDown size={16} />
    </summary><dl className="detail-list">{rows.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <div className="analysis-source-links">
        {boundary.workspace && sale && recordedImpact(e) !== null && <TextLink href={orderHref({ ...boundary, scope: here, order: { id: sale.orderId, channel: e.channel } })}>Bu gündeki sipariş dayanağı</TextLink>}
        {boundary.workspace && "batchId" in e && <TextLink href={ledgerHref(here, boundary, { id: e.batchId, channel: e.channel })}>Hakediş kaydını aç</TextLink>}
        {linkReturns && sale && <TextLink href={`${analysisHref("returns", boundary, { scope: { ...here, from: sale.date, to: sale.date }, through: [e.date, scope.to, sale.date].sort().at(-1), sale: { id: sale.id, channel: e.channel } })}#analiz-dayanak`}>Satışın iade geçmişi</TextLink>}
      </div>
    </details></li>;
  })}</ul>;
}
