"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { CalendarClock, ChevronRight, FolderOpen, ListChecks } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { reviewHref, type ReviewList, type ReviewLocation } from "@/lib/reviews/location";
import { radarHref } from "@/lib/reviews/radar-location";
import { reviewFilters, type ReviewFilter } from "@/lib/reviews/model";
import { reviewFilterLabel, reviewStateLabel, reviewTone } from "@/lib/reviews/presentation";
import { rangeLabel } from "../analysis/common";
import { Badge } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { ReviewHero } from "./detail";

export function ReviewListView({ view, boundary, move }: { view: ReviewList; boundary: DecisionBoundary; move: (p: ReviewLocation) => void }) {
  const { counts, items, today } = view;
  const filter = (state: ReviewFilter) => reviewHref(boundary, { state, q: view.q });
  return <>
    <ReviewHero label="TAKİP PANOSU" title={counts.due ? "Takip günü gelen dosyalar var." : "İncelemeyi takipte tutun."}
      note="Dönem dayanağını ve inceleme geçmişini dosyada saklayın. Takip radarı, ilgili defter değişikliklerini ve yaklaşan takipleri birlikte gösterir." metric="Takip günü geldi" value={number(counts.due)}>
      <div className="control-hero-actions"><Link prefetch={false} href={filter("due")} className="control-hero-link">Bugün ve gecikenleri gör <ChevronRight size={15} /></Link>
        <Link prefetch={false} href={radarHref(boundary)} className="control-hero-link">Takip radarını aç <ChevronRight size={15} /></Link></div>
    </ReviewHero>
    <section className="panel control-panel" aria-label="İnceleme takvimi özeti"><SectionTitle title="İnceleme takvimi" caption={`${dateLabel(today, true)} TSİ · Sayaçlar aramadan bağımsızdır.`}><CalendarClock size={19} /></SectionTitle>
      <div className="review-counts">{(["due","soon","open","waiting","reviewed"] as const).map((state) => <Link prefetch={false} key={state} href={filter(state)} aria-current={view.state === state ? "true" : undefined} aria-label={`${reviewFilterLabel[state]}: ${number(counts[state])}`}>
        <strong>{number(counts[state])}</strong><small>{reviewFilterLabel[state]}</small><ChevronRight size={14} /></Link>)}</div></section>
    <section className="panel control-panel control-jump" id="inceleme-listesi" tabIndex={-1} aria-label="Kontrol dosyaları listesi"><SectionTitle title="Kontrol dosyaları" caption={`${number(items.count)} eşleşme · Önce açık takip tarihi en yakın olanlar`}><ListChecks size={18} /></SectionTitle>
      <ListSearch key={JSON.stringify([view.state,view.q])} view={view} move={move} />
      {items.count ? <ul className="control-results review-files">{items.items.map((r) => <li key={r.id}><Link href={reviewHref(boundary, { id: r.id })} prefetch={false} aria-label={`${r.title} kontrol dosyasını aç`}>
        <span className="control-result-name"><strong>{r.title}</strong><small>{rangeLabel(r.period)} · {r.period.channel === "all" ? "Tüm kanallar" : r.period.channel}</small></span>
        <span><small>Dayanak</small><strong>Defter v{r.version} · r{r.revision}</strong></span>
        <span><small>Takip</small><strong>{r.due ? dateLabel(r.due, true) : "—"}</strong></span>
        <span className="control-result-state"><Badge tone={reviewTone[r.state]}>{reviewStateLabel[r.state]}</Badge></span><ChevronRight size={16} /></Link></li>)}</ul>
        : <EmptyState icon={FolderOpen} title={view.total ? "Bu filtreyle dosya yok" : "Henüz bir kontrol dosyası yok"} text={view.total ? "Tüm dosyaları açın veya aramayı değiştirin." : "Finans defterinden bir tarih ve kanal seçin. Kapanış Kontrolü’nde incelemeyi dosyaya alabilirsiniz."}
          link={view.total ? { href: reviewHref(boundary), label: "Tüm dosyalar" } : { href: controlHref("close", boundary), label: "Kapanış Kontrolü’nü aç" }} />}
      <Pages result={items} label="Kontrol dosyası" onPage={(page) => move({ page, state: view.state, q: view.q })} />
      {view.total > 0 && <div className="review-links"><TextLink href={controlHref("close", boundary)}>Yeni kapsamı Kapanış Kontrolü’nde seç</TextLink></div>}
    </section>
  </>;
}
function ListSearch({ view, move }: { view: ReviewList; move: (p: ReviewLocation) => void }) {
  const [q,setQ] = useState(view.q), [state,setState] = useState(view.state);
  function submit(e: FormEvent) { e.preventDefault(); move({ q, state, page: 1 }); }
  return <form className="analysis-search control-search" aria-label="Kontrol dosyası filtresi" onSubmit={submit}>
    <label className="field-label"><span>Dosya ara</span><input className="ledger-select" type="search" maxLength={80} value={q} placeholder="Dosya adı, kanal veya tarih…" onChange={(e) => setQ(e.target.value)} /></label>
    <label className="field-label"><span>Dosya durumu</span><select className="ledger-select" value={state} onChange={(e) => setState(e.target.value as ReviewFilter)}>{reviewFilters.map((k) => <option key={k} value={k}>{reviewFilterLabel[k]}</option>)}</select></label>
    <button className="button button-neutral" type="submit">Dosyaları filtrele</button>
  </form>;
}
