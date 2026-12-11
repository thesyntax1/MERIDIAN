"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, BookOpenCheck, CalendarClock, ChevronRight, CircleCheck, ClipboardList, Clock3, Layers3, Package, RefreshCw, Truck } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import type { Briefing } from "@/lib/ops/briefing";
import { opsDomains } from "@/lib/ops/model";
import { opsHref } from "@/lib/ops/location";
import { decisionTime, domainLabels, metricText } from "@/lib/ops/presentation";
import { reviewHref } from "@/lib/reviews/location";
import { radarHref } from "@/lib/reviews/radar-location";
import { LedgerErrorNote } from "./ledger/common";
import { CaseSeverity, CaseStatus } from "./ops-badges";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";
import { scopedClient } from "./workspace-client";

const marks = { finance: BookOpenCheck, stock: Package, cash: CalendarClock, purchase: Truck };
type Tone = "green" | "amber" | "neutral";

function Sources({ view, workspace }: { view: Briefing; workspace?: string }) {
  const { ledgerVersion, ledgerCut, stock, hasStockSnapshot, cash, purchases } = view.sources;
  const boundary: Record<string, string> = workspace ? { workspace } : { demo: "1" };
  const params = (values: Record<string, string> = {}) => `?${new URLSearchParams({ ...boundary, ...values })}`;
  const finance = ledgerVersion > 0;
  const sources = [
    { domain: "finance", good: finance, outdated: false, label: finance ? "Kayıtlı" : "Kayıt bekliyor", title: "Finans defteri", href: `/finans-defteri${params()}`,
      note: ledgerCut ? `v${ledgerVersion} · Kayıt kesimi ${dateLabel(ledgerCut, true)}` : "Hakediş veya banka kaydı henüz eklenmedi." },
    { domain: "stock", good: !!stock?.fresh, outdated: !!stock && !stock.fresh, label: stock ? stock.fresh ? "Dayanak uyumlu" : "Güncelle" : "Plan bekliyor", title: "Stok planı",
      href: `/stok-planlayici${params(stock?.id ? { plan: stock.id } : {})}`, note: stock ? `${dateLabel(stock.date, true)} · ${stock.fresh ? "Güncel kaynağa bağlı plan" : "Yeni dayanakla plan gerekli"}` : hasStockSnapshot ? "Stok kesimi var; plan henüz kaydedilmedi." : "Önce etkin stok kesimi aktarın." },
    { domain: "cash", good: !!cash?.fresh, outdated: !!cash && !cash.fresh, label: cash ? cash.fresh ? "Takipte" : "Takip eski" : "Takip yok", title: "Nakit takvimi",
      href: `/nakit-takvimi${params(cash ? { scenario: cash.id } : {})}`, note: cash ? `${dateLabel(cash.date, true)} · ${cash.fresh ? "Senaryo varsayımı" : "Kaynaklar değişti"}` : "Takip için bir senaryoyu açıkça seçin." },
    { domain: "purchase", good: !!purchases && !purchases.late, outdated: !!purchases?.late, label: purchases ? purchases.late ? "Gecikme var" : "Defter var" : "Kayıt yok", title: "Tedarik defteri",
      href: `/tedarik-defteri${params()}`, note: purchases ? `${dateLabel(view.asOf)} kesimi · ${number(purchases.open)} teyitli açık · ${number(purchases.late)} gecikmiş` : workspace ? "Henüz sipariş kaydı bulunmuyor." : "Teyit ve teslim örneği ayrı defterde." },
  ] as const;
  return <section className="panel brief-sources">
    <SectionTitle title="Dayanak durumu" caption="Her masanın kesimi ayrı değerlendirilir." />
    <ul className="brief-list">{sources.map(({ domain, title, note, label, good, outdated, href }) => {
      const Icon = marks[domain];
      const tone: Tone = outdated ? "amber" : good ? "green" : "neutral";
      return <li key={domain}><Link href={href} prefetch={false} className="brief-source-row"><span className={`brief-mark brief-${domain}`}><Icon size={18} /></span>
        <span className="brief-copy"><strong>{title}</strong><small>{note}</small></span><span className={`badge badge-${tone}`}>{label}</span><ChevronRight className="brief-arrow" size={15} /></Link></li>;
    })}</ul>
    <p className="brief-note">Uyum, kaynağın kontrollerde kullanıldığını gösterir; dış kayıtların doğrulandığı anlamına gelmez.</p>
  </section>;
}

function BriefingContent({ view, workspace }: { view: Briefing; workspace?: string }) {
  const { counts, sources } = view;
  const queue = opsHref({ workspace, demo: !workspace });
  const ready = [sources.ledgerVersion > 0, sources.stock?.fresh, sources.cash?.fresh, !!sources.purchases].filter(Boolean).length;
  const hasOlderBasis = !!sources.stock || !!sources.cash;
  const headline = counts.critical > 0 ? "Önce kritik bulgular" : counts.active > 0 ? "İnceleme öncelikleri hazır" : ready ? "Etkin bulgu yok" : hasOlderBasis ? "Dayanakları güncelleyin" : "İlk dayanağı ekleyin";
  const cta = ready ? { href: queue, label: "İnceleme kuyruğunu aç" } : sources.hasStockSnapshot ? { href: "/stok-planlayici", label: "Stok planlayıcıyı aç" }
    : sources.cash ? { href: "/nakit-takvimi", label: "Nakit takvimini aç" } : { href: "/entegrasyonlar#dosyalar", label: "Veri kaynaklarını aç" };
  return <>
    <section className="brief-hero" aria-labelledby="brief-headline">
      <div className="radar-art" aria-hidden="true" />
      <div className="brief-hero-copy"><div className="brief-kicker"><span aria-hidden="true" />{workspace ? "ÖZEL ÇALIŞMA ALANI" : "ÖRNEK · SALT OKUNUR"}<span className="brief-kicker-rule" />{dateLabel(view.asOf, true)} · TSİ</div>
        <h2 id="brief-headline">{headline}</h2><p>{workspace ? "Son kayıtlı kaynakların fotoğrafı. Satış raporunun tarih ve kanal filtrelerinden bağımsızdır." : "Örnek finans ve stok kontrolleri. Nakit ve tedarik senaryoları kendi masalarında ayrı açılır."}</p>
        <Link href={cta.href} prefetch={false} className="button brief-primary">{cta.label}<ArrowRight size={16} /></Link>
      </div>
      <div className="brief-numbers" aria-label="Operasyon özeti">
        <div><small>ETKİN BULGU</small><strong>{number(counts.active)}</strong><span>Açık, incelenen ve bekleyen</span></div>
        <div className={counts.critical ? "brief-critical" : undefined}><small>ETKİN KRİTİK</small><strong>{number(counts.critical)}</strong><span>Önce kontrol edin</span></div>
      </div>
    </section>
    <div className="brief-grid">
      <section className="panel brief-priorities">
        <SectionTitle title="Önce bunları incele" caption="Operasyon kuyruğundan önem sırasıyla ilk 5 bulgu."><TextLink href={queue}>Tüm kuyruk</TextLink></SectionTitle>
        {counts.active > 0 && <nav className="brief-domain-links" aria-label="Alana göre etkin bulgular">{opsDomains.map((domain) => <Link href={opsHref({ workspace, demo: !workspace, domain })} key={domain} prefetch={false} aria-label={`${domainLabels[domain]} · ${number(view.activeByDomain[domain])} etkin bulgu`}>
          {domainLabels[domain]} <strong>{number(view.activeByDomain[domain])}</strong>
        </Link>)}</nav>}
        {!view.priorities.length ? <EmptyState icon={ready ? CircleCheck : Layers3} title={ready ? "Bu kesimde açık öncelik yok" : "Bulgular güncel dayanakla oluşur"} text={ready ? "Kullanılabilir dayanaklar değerlendirildi. Eksik veya eski dayanakta kontrol yapılmış sayılmaz." : "Finans defterini doldurun, stok planı kaydedin veya nakit senaryosunu takibe alın."} /> :
          <ol className="brief-list">{view.priorities.map((item, index) => {
            const Icon = marks[item.domain];
            return <li key={item.key}><Link href={opsHref({ workspace, demo: !workspace, caseKey: item.key, domain: item.domain })} prefetch={false} className="brief-case-row">
              <span className="brief-rank">{String(index + 1).padStart(2, "0")}</span><span className={`brief-mark brief-${item.domain}`}><Icon size={17} /></span>
              <span className="brief-copy"><strong>{item.title}</strong><small>{item.subject}</small></span>
              <span className="brief-case-value"><strong>{metricText(item.metric)}</strong><small>{domainLabels[item.domain]}</small></span>
              <span className="brief-case-badges"><CaseSeverity severity={item.severity} /><CaseStatus state={item.status} />{item.evidenceChanged && <span className="badge badge-amber">Dayanak değişti</span>}</span><ChevronRight className="brief-arrow" size={16} />
            </Link></li>;
          })}</ol>}
        <p className="brief-note"><Clock3 size={14} /> {view.observedAt ? `Son okuma: ${decisionTime.format(new Date(view.observedAt))} · TSİ` : `Örnek kesim: ${dateLabel(view.asOf, true)}`}</p>
      </section>
      <Sources view={view} workspace={workspace} />
    </div>
    <section className="panel brief-history">
      <SectionTitle title="Son kararlar" caption="Kaydedildiği andaki durum. Bulguyu açıp karar dayanağını inceleyin." />
      {!view.decisions.length ? <div className="brief-history-empty"><ClipboardList size={18} /><span>{workspace ? "Henüz bir inceleme kararı kaydedilmedi." : "Örnek kuyruk salt okunur; karar kaydı içermez."}</span></div> :
        <ol className="brief-list brief-events">{view.decisions.map((item) => {
          const Icon = marks[item.domain];
          return <li key={`${item.key}:${item.revision}`}><Link href={opsHref({ workspace, caseKey: item.key })} prefetch={false} className="brief-event-row">
            <span className={`brief-mark brief-${item.domain}`}><Icon size={16} /></span><span className="brief-copy"><strong>{item.title}</strong><small>{item.subject}</small></span><CaseStatus state={item.status} />
            <span className="brief-event-date"><time dateTime={item.createdAt}>{decisionTime.format(new Date(item.createdAt))}</time><small>Karar v{item.revision} · TSİ</small></span><ChevronRight className="brief-arrow" size={15} />
          </Link></li>;
        })}</ol>}
    </section>
  </>;
}

type Request = { pending: true } | { pending: false; view: Briefing } | { pending: false; error: string };
function PrivateBriefing({ workspace }: { workspace: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<Request>({ pending: true });
  useEffect(() => {
    const controller = new AbortController();
    scopedClient(workspace, invalidateWorkspace)("briefing", { signal: controller.signal })
      .then((response) => response.json()).then((view: Briefing) => { if (!controller.signal.aborted) setState({ pending: false, view }); })
      .catch((e: unknown) => { if (!controller.signal.aborted) setState({ pending: false, error: e instanceof Error ? e.message : "Brifing okunamadı." }); });
    return () => controller.abort();
  }, [workspace, invalidateWorkspace, refresh]);
  const reload = () => { setState({ pending: true }); setRefresh((r) => r + 1); };
  return <>
    <BriefingHeading workspace={workspace}><button type="button" className="button button-neutral" disabled={state.pending} onClick={reload}><RefreshCw size={16} /> Brifingi yenile</button></BriefingHeading>
    {state.pending ? <div className="panel brief-loading" role="status"><Layers3 size={22} /> Çalışma alanı dayanakları okunuyor…</div> : "error" in state ?
      <div className="panel brief-error"><LedgerErrorNote>{state.error}</LedgerErrorNote><button type="button" className="button button-neutral" onClick={reload}>Tekrar dene</button></div> :
      <BriefingContent view={state.view} workspace={workspace} />}
  </>;
}

function BriefingHeading({ children, workspace }: { children?: React.ReactNode; workspace?: string }) {
  return <PageHeading eyebrow="KARAR MASASI" title="Çalışma brifingi" subtitle="Öncelikleri, kaynakların durumunu ve son kararları birlikte görün.">
    <TextLink href={reviewHref(workspace ? { workspace } : { demo: true })}>Kontrol dosyaları</TextLink><TextLink href={radarHref(workspace ? { workspace } : { demo: true })}>Takip radarı</TextLink>
    <TextLink href="/karar-defteri">Karar defteri ve takip</TextLink><TextLink href="/genel-bakis">Satış performansı</TextLink>{children}
  </PageHeading>;
}
export function BriefingDesk({ sample }: { sample: Briefing }) {
  const { snapshot, signupAllowed } = useWorkspace();
  const id = snapshot?.workspace.id;
  return <div className="page-flow brief-page">
    {id ? <PrivateBriefing key={id} workspace={id} /> : <><BriefingHeading />{signupAllowed === null ? <div className="panel brief-loading" role="status"><Layers3 size={22} /> Çalışma alanı kontrol ediliyor…</div> : <BriefingContent view={sample} />}</>}
  </div>;
}
