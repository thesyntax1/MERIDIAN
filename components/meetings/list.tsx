"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Archive, ArrowDown, ArrowRight, CalendarClock, ClipboardList, Clock3, FileStack, ListChecks } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { meetingAttention, meetingHref, meetingStates, type MeetingFilters } from "@/lib/meetings/location";
import { meetingLabels } from "@/lib/meetings/model";
import { itemTiming, timingLabel, type MeetingList, type MeetingSummary } from "@/lib/meetings/view";
import { packetHome } from "@/lib/reviews/packet-location";
import { Badge } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";

export const meetingListAnchor = "oturum-listesi";
const stateLabels = { all: "Tüm oturumlar", ...meetingLabels };
const attentionLabels = { all: "Tüm takip günleri", ...timingLabel };
function ReadingRow({ row, boundary, today }: { row: MeetingSummary; boundary: DecisionBoundary; today: string }) {
  const r = row, timing = itemTiming(r.next, today);
  return <li><Link href={meetingHref(boundary, { id: r.id })} className="meeting-list-card" prefetch={false} aria-label={`${r.title} oturumunu aç`}>
    <span className="section-icon"><ClipboardList size={19} aria-hidden="true" /></span><div className="meeting-list-main"><div><h3>{r.title}</h3><Badge tone={r.state === "archived" ? "neutral" : "green"}>{meetingLabels[r.state]}</Badge></div>
      <p>Sabit defter v{r.version} · Oturum r{r.revision}{r.waiting ? ` · ${number(r.waiting)} kaynak bekliyor` : ""}</p></div>
    <div className="meeting-list-progress"><small>Gündem ilerlemesi</small><strong>{number(r.resolved)} / {number(r.total)} karar</strong><progress max={r.total} value={r.resolved} aria-label="Karar kaydedilen gündem maddeleri" /></div>
    <div className="meeting-list-date"><small>İlk açık takip</small><strong>{r.next ? dateLabel(r.next, true) : "Açık takip yok"}</strong>{r.next && <Badge tone={timing === "overdue" ? "amber" : timing === "today" ? "blue" : "neutral"}>{timingLabel[timing]}</Badge>}</div>
    <ArrowRight size={16} className="meeting-list-arrow" aria-hidden="true" />
  </Link></li>;
}
export function MeetingListView({ view, boundary, move }: { view: MeetingList; boundary: DecisionBoundary; move: (next: MeetingFilters) => void }) {
  const { counts, filters, today, items } = view, [q, setQuery] = useState(filters.q);
  const sample = !!boundary.demo;
  function search(e: FormEvent) { e.preventDefault(); move({ ...filters, q: q.trim(), page: 1 }); }
  return <>
    <section className="meeting-hero" aria-label="İnceleme oturumu çalışma biçimi"><div><span className="meeting-kicker"><ListChecks size={17} aria-hidden="true" /> {sample ? "SALT OKUNUR ÖRNEK" : "KANITLI TAKİP"}</span>
      <h2>Dayanak hazır. Sıradaki adım belli.</h2><p>Sabit bir paketten gündem oluşturun, kaynak bekleyen işleri ayırın ve her kararı değişmeyen bir tutanağa bağlayın.</p>
      <div className="meeting-hero-tools"><Link href={packetHome(boundary)} prefetch={false} className="meeting-hero-link">{sample ? "Örnek paketi aç" : "İnceleme paketlerinden başla"} <ArrowRight size={15} aria-hidden="true" /></Link>
        <a className="meeting-hero-link secondary" href={`#${meetingListAnchor}`}>Oturumlara geç <ArrowDown size={15} aria-hidden="true" /></a></div></div>
      <div className="meeting-hero-clock"><CalendarClock size={22} aria-hidden="true" /><small>{sample ? "ÖRNEK TAKİP GÜNÜ" : "İSTANBUL TAKİP GÜNÜ"}</small><strong>{dateLabel(today, true)}</strong><span>Defter ve ödeme kayıtları değişmez.</span></div></section>
    <section className="panel meeting-panel" aria-label="Gündem takip özeti"><SectionTitle title="Takip özeti" caption="Sayılar oturum başına değil, açık gündem maddesi başına hesaplanır."><Clock3 size={18} aria-hidden="true" /></SectionTitle>
      <dl className="meeting-kpis">{([ ["Açık gündem", counts.openItems, "neutral"], ["Gecikmiş", counts.overdue, "amber"], ["Bugün", counts.today, "blue"], ["7 gün içinde", counts.soon, "green"] ] as const).map(([label, count, tone]) => <div key={label} data-tone={tone}><dt>{label}</dt><dd>{number(count)}</dd></div>)}</dl>
    </section>
    <section id={meetingListAnchor} tabIndex={-1} className="panel meeting-panel meeting-focus" aria-label="Oturum listesi"><SectionTitle title="İnceleme oturumları" caption={`${number(counts.active)} takipte · ${number(counts.archived)} arşivde`}><Archive size={18} aria-hidden="true" /></SectionTitle>
      <div className="meeting-list-controls"><div className="analysis-filters" role="group" aria-label="Oturum durumu">{meetingStates.map((state) => <button key={state} type="button" aria-pressed={state === filters.state} onClick={() => move({ ...filters, state, page: 1 })}>{stateLabels[state]}</button>)}</div>
      <form className="meeting-filter-form" onSubmit={search} aria-label="Oturumları filtrele">
        <label className="field-label"><span>Oturum ara</span><input type="search" className="ledger-select" placeholder="Örn. banka veya gider" maxLength={80} value={q} onChange={(e) => setQuery(e.target.value)} /></label>
        <label className="field-label"><span>Takip günü</span><select className="ledger-select" value={filters.attention} onChange={(e) => move({ ...filters, q: q.trim(), attention: e.target.value as MeetingFilters["attention"], page: 1 })}>{meetingAttention.map((a) => <option key={a} value={a}>{attentionLabels[a]}</option>)}</select></label>
        <button type="submit" className="button button-neutral">Oturumları filtrele</button>
      </form></div>
      <p className="meeting-caption meeting-padded" role="status">{number(items.count)} eşleşen oturum</p>
      {items.count > 0 ? <ul className="meeting-list">{items.items.map((r) => <ReadingRow key={r.id} row={r} boundary={boundary} today={today} />)}</ul> : <EmptyState icon={FileStack}
        title={counts.active + counts.archived ? "Bu filtrede oturum yok" : "Henüz bir inceleme oturumu yok"}
        text={counts.active + counts.archived ? "Arama veya takip filtresini değiştirip yeniden deneyin." : "Takip Radarından bir paket açın ve “Gündem oluştur” ile ilk maddeleri seçin."} />}
      <Pages label="Oturum" result={items} onPage={(page) => move({ ...filters, page })} />
      {!items.count && <div className="meeting-padded meeting-foot"><TextLink href={counts.active + counts.archived ? meetingHref(boundary) : packetHome(boundary)}>{counts.active + counts.archived ? "Filtreleri temizle" : "İnceleme paketlerine git"}</TextLink></div>}
    </section>
  </>;
}
