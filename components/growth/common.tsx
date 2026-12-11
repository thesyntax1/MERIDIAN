"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Boxes, ClipboardCheck, ShoppingBasket, type LucideIcon } from "lucide-react";
import type { DecisionBoundary } from "@/lib/decision/location";
import { growthHref, growthTools, type GrowthTool, type Segment } from "@/lib/growth/query";
import type { LedgerScope } from "@/lib/ledger/contracts";

export const growthMeta: Record<GrowthTool, { title: string; caption: string; Icon: LucideIcon; step: string }> = {
  portfolio: { title: "Ürün portföyü", caption: "Satış payını, kayıtlı sonucu ve ürün maliyeti kapsamını aynı SKU listesinde okuyun.", Icon: Boxes, step: "ÖNCELİKLENDİR" },
  baskets: { title: "Sepet laboratuvarı", caption: "Birlikte sipariş edilen ürünleri, kanalın kendi sepetleri ve kaynak satış satırlarıyla inceleyin.", Icon: ShoppingBasket, step: "İLİŞKİYİ İNCELE" },
  costs: { title: "Maliyet tamamlama", caption: "Eksik maliyet satırlarını bulun, belgeli toplamı hazırlayın ve yeni sürüme geçmeden etkisini doğrulayın.", Icon: ClipboardCheck, step: "KAPSAMI TAMAMLA" },
};
export const segmentLabels: Record<Segment, string> = { all: "Tüm gruplar", A: "A · Ana pay", B: "B · Sonraki pay", C: "C · Uzun kuyruk", none: "Satış payı yok" };
export const costLabels = { all: "Tümü", missing: "Maliyet kaydı yok", after: "Maliyet kesimden sonra", costed: "Kesimde maliyet var" } as const;
export const portfolioSortLabels = { sales: "İndirim sonrası satış", result: "Kayıtlı sonuç", units: "Satılan adet" } as const;
export const basketSortLabels = { count: "Birlikte sipariş sayısı", lift: "Birliktelik katsayısı" } as const;
export const liftLabel = (v: number) => `${v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}×`;

export function GrowthTabs({ current, boundary, scope }: { current: GrowthTool; boundary: DecisionBoundary; scope?: LedgerScope }) {
  return <nav className="growth-tabs" aria-label="Büyüme masaları">{growthTools.map((tool) => {
    const { title, Icon, step } = growthMeta[tool];
    return <Link key={tool} href={growthHref(tool, boundary, { scope })} prefetch={false} aria-current={current === tool ? "page" : undefined}>
      <span className="growth-symbol"><Icon size={19} strokeWidth={1.8} /></span><span><small>{step}</small><strong>{title}</strong></span><ArrowUpRight size={15} />
    </Link>;
  })}</nav>;
}

export function GrowthHero({ kind, tagline, title, note, label, value, foot }: { kind: GrowthTool; tagline: string; title: string; note: string; label: string; value: ReactNode; foot: ReactNode }) {
  const Icon = growthMeta[kind].Icon;
  return <section className={`growth-hero growth-hero-${kind}`} aria-label={title}>
    <div><span className="growth-kicker"><Icon size={17} />{tagline}</span><h2>{title}</h2><p>{note}</p></div>
    <div className="growth-hero-stat"><small>{label}</small><strong>{value}</strong><p>{foot}</p></div>
  </section>;
}
