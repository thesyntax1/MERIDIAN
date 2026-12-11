"use client";

import { useId } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { TextLink } from "./ui";
import { useWorkspace } from "./workspace";

export function IntelHero({ expanded = false, compact = false }: { expanded?: boolean; compact?: boolean }) {
  const { openActions, report, setDetail } = useWorkspace();
  const signal = openActions.find((action) => action.type === "margin") ?? openActions[0];
  const titleId = useId();
  let headline = "Şimdilik açık sinyal yok";
  let description = "Bir sonraki adım için giderlerinizi ürün bazında inceleyin.";
  if (signal) {
    headline = signal.type === "margin" ? "Kâr marjı için erken uyarı" : signal.type === "stock" ? "Bir ürün için stok riski var" : "Bir ödemeyi kontrol edin";
    description = compact ? `${signal.subject} · ${signal.badge}` : signal.type === "payment" ? `${signal.subject} için beklenen tutar ile alınan ödeme arasında fark var.` : signal.description;
  } else if (!report.products.length) {
    headline = "Bu aralıkta kayıt yok";
    description = "Farklı bir tarih aralığı veya kanal seçin.";
  }
  return <section className={`intel-hero${expanded ? " intel-hero-expanded" : ""}${compact ? " intel-hero-compact" : ""}`} aria-labelledby={titleId}>
    <div className="radar-art" aria-hidden="true" />
    <div className="intel-copy">
      <div className="intel-eyebrow"><Sparkles size={14} strokeWidth={1.8} /><span>MERIDIAN INTELLIGENCE</span></div>
      <h2 id={titleId}>{headline}</h2><p>{description}</p>
      {signal ? <button type="button" className="hero-link" onClick={() => setDetail({ type: "action", id: signal.id })}>İçgörüyü incele <ArrowUpRight size={15} /></button>
        : <TextLink href="/karlilik" externalArrow>Kârlılık analizine git</TextLink>}
    </div>
  </section>;
}
