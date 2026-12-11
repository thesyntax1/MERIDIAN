"use client";

import Link from "next/link";
import { Activity, ArrowUpRight, BookOpenCheck, ChevronDown, ClipboardCheck, GitBranch, ReceiptText, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { eventName, faceAmount, type AnalysisSource } from "@/lib/analysis/source";
import { dateLabel, number } from "@/lib/commerce";
import { controlPath } from "@/lib/control/location";
import { controlHref, controlTools, type ControlPath, type ControlTool } from "@/lib/control/query";
import type { ControlBoard } from "@/lib/control/report";
import type { DecisionBoundary } from "@/lib/decision/location";
import type { LedgerScope } from "@/lib/ledger/contracts";
import { tryText } from "@/lib/ledger/export";
import { chargeLabels, keyOf } from "@/lib/ledger/model";
import { orderHref } from "@/lib/ledger/order-links";
import { EmptyState, TextLink } from "../ui";

export const controlMeta: Record<ControlTool, { title: string; caption: string; step: string; Icon: LucideIcon }> = {
  close: { title: "Kapanış kontrolü", caption: "Sonuç, hakediş ve banka kayıtlarını aynı kesimde okuyun; hangi farkın hangi kaynağa dayandığını görün.", step: "KESİMİ İNCELE", Icon: ClipboardCheck },
  expenses: { title: "Gider atlası", caption: "Giderin türünü, kaynağını ve bağlı satışını bulun. Sonuca giren kayıtları nakit kesintilerinden ayırın.", step: "GİDERİ İZLE", Icon: ReceiptText },
  bridge: { title: "Satış köprüsü", caption: "İki eşit dönemin indirim sonrası satış farkını adet, ürün karması ve fiyat etkilerine ayırın.", step: "FARKI AÇIKLA", Icon: GitBranch },
  pulse: { title: "Maliyet nabzı", caption: "Birim maliyeti eşit gözlem pencerelerinde karşılaştırın; geç, eksik ve henüz olgunlaşmamış kayıtları ayırın.", step: "MALİYETİ KIYASLA", Icon: Activity },
};
export type DeskProps = { boundary: DecisionBoundary; move: (patch: ControlPath, anchor?: string) => void };
export const cash = (n: number | null) => {
  if (n === null) return "—";
  const [whole, fraction] = tryText(Math.abs(n)).split(".");
  return `${n < 0 ? "-" : ""}₺${number(Number(whole))},${fraction}`;
};
export const delta = (n: number | null) => n !== null && n > 0 ? `+${cash(n)}` : cash(n);
export const shown = (n: number | null) => n === null ? "—" : number(n);
export function ControlTabs({ tool, boundary, board }: { tool: ControlTool; boundary: DecisionBoundary; board?: ControlBoard }) {
  return <nav className="analysis-tabs control-tabs" aria-label="Kontrol masaları">{controlTools.map((k) => {
    const { title, step, Icon } = controlMeta[k];
    return <Link key={k} href={controlHref(k, boundary, k === board?.kind ? controlPath(board) : { scope: board?.scope })} prefetch={false} aria-current={k === tool ? "page" : undefined}>
      <span className="analysis-tab-icon"><Icon size={18} strokeWidth={1.85} /></span><span><small>{step}</small><strong>{title}</strong></span><ArrowUpRight size={14} />
    </Link>;
  })}</nav>;
}
export function ControlHero({ tool, title, note, label, value, foot, children }: { tool: ControlTool; title: string; note: string; label: string; value: ReactNode; foot: ReactNode; children?: ReactNode }) {
  const { Icon, step } = controlMeta[tool];
  return <section className={`control-hero control-hero-${tool}`} aria-label={title}>
    <div><span className="control-kicker"><Icon size={18} /> {step}</span><h2>{title}</h2><p>{note}</p>{children}</div>
    <div className="control-hero-stat"><small>{label}</small><strong>{value}</strong><p>{foot}</p></div>
  </section>;
}
export function Badge({ tone = "neutral", children }: { tone?: string; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
export function ValuePairs({ values }: { values: [string, ReactNode][] }) {
  return <dl className="control-pairs">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
export function ScopeNotice({ children }: { children: ReactNode }) {
  return <p className="control-note"><BookOpenCheck size={16} /> <span>{children}</span></p>;
}
export function Blank({ title = "Bu filtreyle kayıt bulunamadı", text = "Aramayı temizleyin veya başka bir kapsam deneyin. Kayıt yokluğu, tutarın sıfır olduğunu göstermez." }: { title?: string; text?: string }) {
  return <EmptyState title={title} text={text} />;
}

const proofState = { included: ["Pencere içinde", "green"], outside: ["Pencere dışında", "amber"], ready: ["Pencere tamam", "green"], late: ["Geç kayıt", "amber"], missing: ["Bağlı maliyet yok", "red"], pending: ["Pencere açık", "blue"] } as const;
type ProofAnnotation = { label: string; tone: string; reason: string; anchor?: string; link?: { href: string; label: string } };
type ProofRow = AnalysisSource & { cohort?: "prior" | "recent"; deadline?: string; state?: keyof typeof proofState; role?: "batch" | "source"; capacity?: number; assigned?: number; remaining?: number; annotation?: ProofAnnotation };
export function ControlSources({ records, scope, boundary }: { records: readonly ProofRow[]; scope: LedgerScope; boundary: DecisionBoundary }) {
  return <ul className="analysis-sources control-sources">{records.map(({ row: { event: e, origin, version }, sale, impact, cohort, deadline, state, role, capacity, assigned, remaining, annotation }) => {
    const label = e.kind === "charge" ? chargeLabels[e.category] : eventName[e.kind];
    const values: [string, ReactNode][] = [["Kaynak dosya", `${origin.file} · kayıt ${number(origin.row)} · v${version}`], ["İşlem tarihi", dateLabel(e.date, true)], [e.kind === "sale" ? "İndirim sonrası satış" : "Satır tutarı", delta(faceAmount(e))], [annotation ? "Dönem sonucuna satır etkisi" : "Kayıtlı sonuca satır etkisi", impact === null ? "Sonuca girmez" : delta(impact)]];
    if (annotation) values.unshift(["Neden bu farkta?", annotation.reason]);
    if (e.kind === "sale") values.push(["Brüt / indirim / adet", `${cash(e.gross)} / ${cash(e.discount)} / ${number(e.units)}`]);
    if (e.kind === "charge") values.push(["Kaynak türü", e.cash === "platform" ? "Platformdan kesilen" : "Harici"], ...(e.amount < 0 ? [["Kayıt yönü", "Gider alacağı / ters kayıt"] as [string, string]] : []));
    if ("batchId" in e) values.push(["Hakediş", e.batchId]);
    if ("sourceId" in e) values.push(["Bağlı olay", e.sourceId ? `${e.sourceKind} · ${e.sourceId}` : "Bağlı kaynak yok"]);
    if ("reverses" in e && e.reverses) values.push(["Ters çevrilen hareket", e.reverses]);
    if (sale && e.kind !== "sale") values.push(["Özgün satış", `${sale.id} · ${dateLabel(sale.date, true)} · ${sale.origin.file}, kayıt ${number(sale.origin.row)}, v${sale.version}`]);
    if (sale) values.push(["SKU / sipariş", `${sale.sku} · ${sale.orderId}`]);
    if (deadline) values.push(["Maliyet penceresi sonu", dateLabel(deadline, true)]);
    if (remaining !== undefined) values.push(["Kaynağın dağıtılabilir tutarı", delta(capacity ?? null)], ["Bu kesime kadar dağıtılan", delta(assigned ?? null)], ["Açık kalan · mahsup edilmemiş", delta(remaining)]);
    const tag = annotation ? [annotation.label, annotation.tone] : state ? proofState[state] : role === "source" ? ["Bağlı kaynak", "blue"] : e.date < scope.from && !cohort ? ["Dönem öncesi", "blue"] : [cohort === "prior" ? "Önceki dönem" : cohort === "recent" ? "Bu dönem" : `v${version}`, "neutral"];
    return <li key={keyOf(e)} id={annotation?.anchor}><details className="analysis-source"><summary>
      <div><span>{label} · {e.channel}{cohort && state ? ` · ${cohort === "prior" ? "Önceki" : "Bu dönem"}` : ""}</span><strong>{e.id}{sale ? ` · ${sale.product}` : ""}</strong><small>{dateLabel(e.date)} · {origin.file} · kayıt {number(origin.row)} · v{version}</small></div>
      <div><Badge tone={tag[1]}>{tag[0]}</Badge><strong>{delta(remaining ?? faceAmount(e))}</strong></div><ChevronDown size={16} />
    </summary><dl className="detail-list">{values.map(([key, val]) => <div key={key}><dt>{key}</dt><dd>{val}</dd></div>)}</dl>
      {annotation?.link && <div className="analysis-source-links"><TextLink href={annotation.link.href}>{annotation.link.label}</TextLink></div>}
      {boundary.workspace && sale && impact !== null && <div className="analysis-source-links"><TextLink href={orderHref({ ...boundary, scope: { version: scope.version, channel: e.channel, from: e.date, to: e.date }, order: { id: sale.orderId, channel: e.channel } })}>Siparişin bu günkü dayanağı</TextLink></div>}
    </details></li>;
  })}</ul>;
}
