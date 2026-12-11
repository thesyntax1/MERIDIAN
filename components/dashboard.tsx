"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarClock, ChevronRight, CircleCheck, ClipboardCheck, FolderInput, ScanSearch, Truck } from "lucide-react";
import { ChannelPanel, KpiGrid, ProductsTable, SalesReportBasis } from "./financial";
import { actionTone, SignalIcon } from "./signals";
import { IntelHero } from "./intel-hero";
import { TrendChart } from "./visuals";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";

const desks = [
  { href: "/kar-denetimi", icon: ScanSearch, tone: "fern", title: "Kâr denetimi", label: "FİNANS", text: "Zarar yazan SKU’yu ve incelenecek hakediş farkını kaynağıyla gör." },
  { href: "/stok-planlayici", icon: Truck, tone: "blue", title: "Stok planlayıcı", label: "PLANLAMA", text: "Talebi ve bütçeyi tarihli alım sepetine dönüştür." },
  { href: "/tedarik-defteri", icon: ClipboardCheck, tone: "ochre", title: "Tedarik defteri", label: "SATIN ALMA", text: "Teyit, kısmi teslim ve kalan adetleri izle." },
  { href: "/nakit-takvimi", icon: CalendarClock, tone: "plum", title: "Nakit takvimi", label: "LİKİDİTE", text: "Vade ve gecikme senaryolarında kasa tamponunu gör." },
];

function Workflows() {
  return <section className="overview-desks" aria-labelledby="desk-title">
    <div className="desk-heading"><div><span className="eyebrow"><span /> HIZLI GEÇİŞ</span><h2 id="desk-title">Çalışma masaları</h2></div><div className="page-tools"><TextLink href="/pazar-acilimi">Pazar açılımı</TextLink><TextLink href="/satis-ritmi">Planlama masaları</TextLink><TextLink href="/urun-portfoyu">Büyüme masaları</TextLink><TextLink href="/entegrasyonlar#dosyalar">Veri kaynakları</TextLink></div></div>
    <div className="desk-grid">{desks.map(({ href, icon: Icon, title, text, tone, label }) => <Link href={href} prefetch={false} className={`panel desk-card desk-${tone}`} key={href}>
      <span className="desk-top"><span className="desk-icon"><Icon size={18} strokeWidth={1.75} /></span><ArrowUpRight className="desk-arrow" size={17} strokeWidth={1.8} /></span>
      <span className="desk-label">{label}</span><h3>{title}</h3><p>{text}</p>
    </Link>)}</div>
  </section>;
}

function Priorities() {
  const { openActions, setDetail } = useWorkspace();
  return <section className="panel priorities">
    <SectionTitle title="Öncelikli aksiyonlar" caption="Bu görünümde öne çıkan kontroller"><span className={`action-count${openActions.length ? "" : " action-count-clear"}`}><i />{openActions.length} açık</span></SectionTitle>
    {openActions.length ? <div className="priority-list">{openActions.slice(0, 3).map((action) => <button type="button" className="priority-row" key={action.id} onClick={() => setDetail({ type: "action", id: action.id })}>
      <SignalIcon type={action.type} /><span className="priority-copy"><strong>{action.title}</strong><small>{action.type === "payment" ? action.subject.split(" · ")[0] : action.subject}</small></span>
      <span className={`priority-value value-${actionTone[action.type]}`}>{action.badge}</span><ChevronRight size={15} className="priority-arrow" />
    </button>)}</div> : <div className="priority-empty"><CircleCheck size={23} /><strong>Açık aksiyon yok</strong><span>Bu görünümde yeni sinyal bulunmadı.</span></div>}
    <div className="priority-footer"><TextLink href="/anomaliler">Tüm aksiyonları gör</TextLink></div>
  </section>;
}

export function Dashboard() {
  const { report, source, snapshot } = useWorkspace();
  const missingSales = !!snapshot && !source.entries.length;
  return <div className="page-flow overview-page">
    <PageHeading eyebrow="PERFORMANS MERKEZİ" title="Ticari genel bakış" subtitle="Satış, kayıtlı giderlerle hesaplanan kâr ve ticari riskler." channel={!missingSales} period={!missingSales} exportButton={!missingSales}><TextLink href="/brifing">Brifingi aç</TextLink><TextLink href="/kapanis-kontrolu">Kontrol masaları</TextLink><TextLink href="/kar-denetimi">Kâr denetimini aç</TextLink><TextLink href="/kanal-radari">Analiz masaları</TextLink></PageHeading>
    {missingSales ? <>
      <section className="panel overview-onboarding"><span className="onboarding-index">01 / VERİ KAYNAĞI</span><EmptyState title="İlk satış dosyanızı yükleyin" text="Özel çalışma alanınıza örnek tutar karışmaz. Satış ve maliyet kayıtlarını yüklediğinizde göstergeler burada oluşur." icon={FolderInput} link={{ href: "/entegrasyonlar#dosyalar", label: "Veri dosyalarını aç" }} /></section>
      <Workflows />
    </> : <>
      <KpiGrid emphasizeProfit />
      <SalesReportBasis />
      <div className="board-grid overview-main"><TrendChart daily={report.daily} hasData={report.products.length > 0} /><div className="overview-side"><IntelHero compact /><Priorities /></div></div>
      <Workflows />
      <div className="board-grid overview-bottom"><ProductsTable preview /><ChannelPanel controls={false} /></div>
    </>}
  </div>;
}
