"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, BookMarked, CalendarClock, CalendarDays, CalendarRange, ClipboardCheck, Clock3, Fingerprint, ListChecks } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { decisionHref, exampleDecisionHref, type DecisionBoundary } from "@/lib/decision/location";
import { trialHref } from "@/lib/trials/location";
import type { TrialBoard } from "@/lib/trials/list";
import { trialFilters, type TrialEntry, type TrialState, type TrialWindow } from "@/lib/trials/model";
import { trialLabels, trialTones } from "@/lib/trials/presentation";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";

export const trialRange = ({ from, to }: { from: string; to: string }) => from === to ? dateLabel(from, true) : `${dateLabel(from)} – ${dateLabel(to, true)}`;
export const pricingHref = (boundary: DecisionBoundary) => boundary.demo ? `${exampleDecisionHref}#fiyat-studyosu` : decisionHref(boundary);
const moment = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
export const trialMoment = (instant: string) => moment.format(new Date(instant));
export function TrialStatus({ status, asOf, window }: { status: TrialState; asOf: string; window: TrialWindow }) {
  const due = status === "tracking" && window.review <= asOf;
  return <span className={`badge badge-${due ? "amber" : trialTones[status]}`}>{due ? "Vadesi geldi" : trialLabels[status]}</span>;
}
function RowLink({ row, boundary, asOf }: { row: TrialEntry; boundary: DecisionBoundary; asOf: string }) {
  return <Link prefetch={false} className="trial-row" href={trialHref({ ...boundary, trial: row.id })} aria-label={`${row.title} kararını aç`}>
    <span><strong>{row.title}</strong><small>{row.sku} · {row.channel}</small></span>
    <span><TrialStatus asOf={asOf} status={row.status} window={row.window} /><small>{row.status === "tracking" ? `İnceleme ${dateLabel(row.window.review)}` : `R${row.revision} · ${trialMoment(row.createdAt)}`}</small></span><ArrowRight size={16} />
  </Link>;
}
function Calendar({ data, boundary }: { data: TrialBoard; boundary: DecisionBoundary }) {
  const dateGroups = new Map<string, TrialEntry[]>();
  for (const row of data.calendar) {
    const rows = dateGroups.get(row.window.review);
    if (rows) rows.push(row);
    else dateGroups.set(row.window.review, [row]);
  }
  return <section className="panel trial-calendar" id="takip-takvimi" aria-label="Takip takvimi">
    <SectionTitle title="Takip takvimi" caption={`İstanbul günü · ${dateLabel(data.asOf, true)}`}><span className="trial-icon"><CalendarDays size={18} /></span></SectionTitle>
    {!dateGroups.size ? <div className="trial-calendar-empty"><CalendarRange size={21} /><div><strong>Henüz açık takip yok</strong><p>Taslağı takibe aldığınızda inceleme günü burada görünür. Otomatik bildirim gönderilmez.</p></div></div>
      : <ol className="trial-calendar-days">{[...dateGroups].map(([date, rows]) => <li key={date}>
        <div className="trial-calendar-day"><time dateTime={date}>{dateLabel(date, true)}</time><span className={`badge badge-${date <= data.asOf ? "amber" : "blue"}`}>{date <= data.asOf ? date === data.asOf ? "Bugün" : "Vade geçti" : "Planlandı"}</span></div>
        <ul>{rows.map((row) => <li key={row.id}><Link prefetch={false} href={trialHref({ ...boundary, trial: row.id })} aria-label={`${row.title} takvim kaydını aç`}>
          <span><strong>{row.title}</strong><small>{row.sku} · {trialRange(row.window)} takip</small></span><ArrowRight size={15} /></Link></li>)}</ul>
      </li>)}</ol>}
    {data.counts.tracking > data.calendar.length && <div className="trial-all-active"><TextLink href={trialHref({ ...boundary, filter: "tracking" })}>{number(data.counts.tracking)} açık takibin tümü</TextLink></div>}
    <p className="card-note">Vade, ölçümün hazır olduğu anlamına gelmez. Aynı kanalın kaynak kesimi ayrıca kontrol edilir.</p>
  </section>;
}
export function Board({ data, boundary }: { data: TrialBoard; boundary: DecisionBoundary }) {
  const router = useRouter();
  return <>
    <section className="trial-intro" aria-label="Plan, takip ve ölçüm">
      <div><span className="trial-kicker"><Fingerprint size={15} /> ÜÇ ADIMDA İZLENEBİLİR KARAR</span><h2>Varsayımı sakla,<br className="trial-desktop-break" /> sonucu defterden oku.</h2>
        <p>Model ile gerçekleşeni karıştırmadan bir ürün ve kanalın eşit uzunluktaki iki dönemini izleyin.</p>
        <TextLink href={pricingHref(boundary)}>{boundary.demo ? "Örnek Fiyat Stüdyosu" : "Fiyat Stüdyosu’na git"}</TextLink></div>
      <ol><li><span><BookMarked size={17} /></span><div><strong>Planı kaydet</strong><small>A/B girdisi, hipotez ve taban kesimi sabitlenir.</small></div></li>
        <li><span><CalendarClock size={17} /></span><div><strong>Takibi başlat</strong><small>Tarihi gör, not ekle; gerekirse takvim dosyası indir.</small></div></li>
        <li><span><ClipboardCheck size={17} /></span><div><strong>Ölçümü sabitle</strong><small>Kaynağı incele, açık onayla karar sonucunu sabitle.</small></div></li></ol>
    </section>
    <section className="trial-stats" aria-label="Karar durumu özeti">
      {([
        { key: "due", name: "Vadesi geldi", caption: "Açık inceleme", Icon: Clock3, tone: "amber" },
        { key: "soon", name: "7 gün içinde", caption: "Yaklaşan inceleme", Icon: CalendarDays, tone: "blue" },
        { key: "measured", name: "Ölçüm kaydedildi", caption: "Sabit sonuç kaydı", Icon: ClipboardCheck, tone: "green" },
      ] as const).map(({ key, name, caption, Icon, tone }) => <Link key={key} href={`${trialHref({ ...boundary, filter: key })}#karar-kayitlari`} prefetch={false} className={`panel trial-stat trial-stat-${tone}`} aria-label={`${name}: ${data.counts[key]} karar`}>
        <span className="trial-icon"><Icon size={18} /></span><span><small>{name}</small><strong>{number(data.counts[key])}</strong><small className="trial-stat-note">{caption}</small></span><ArrowRight size={15} />
      </Link>)}
    </section>
    <div className="trial-board">
      <Calendar data={data} boundary={boundary} />
      <section className="panel" id="karar-kayitlari" aria-label="Karar kayıtları">
        <SectionTitle title="Karar kayıtları" caption={`${number(data.counts.all)} kayıt · Taslak, takip ve sabit sonuçlar`}><span className="trial-icon"><ListChecks size={18} /></span></SectionTitle>
        <nav className="trial-filters" aria-label="Karar durumu filtresi">{trialFilters.map((key) => <Link key={key} prefetch={false} href={trialHref({ ...boundary, filter: key })} scroll={false}
          aria-current={data.filter === key ? "true" : undefined}>{trialLabels[key]} <small>{data.counts[key]}</small></Link>)}</nav>
        {data.entries.count ? <ul className="trial-row-list">{data.entries.items.map((row) => <li key={row.id}><RowLink row={row} boundary={boundary} asOf={data.asOf} /></li>)}</ul>
          : <EmptyState icon={BookMarked} title={data.counts.all ? "Bu filtrede karar yok" : "İlk kararınızı kaydedin"}
            text={data.counts.all ? "Diğer kararları görmek için filtreyi değiştirin." : "Bir defter kesiminde SKU seçin, fiyat varsayımlarını hesaplayın ve buraya taslak olarak kaydedin."}
            link={data.counts.all ? { href: trialHref(boundary), label: "Tüm kararlar" } : { href: pricingHref(boundary), label: "Fiyat Stüdyosu’na git" }} />}
        <Pages result={data.entries} label="Karar kaydı" onPage={(page) => router.push(trialHref({ ...boundary, filter: data.filter, page }), { scroll: false })} />
      </section>
    </div>
  </>;
}
