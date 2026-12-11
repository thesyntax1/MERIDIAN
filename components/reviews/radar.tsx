"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowRight, CalendarClock, CalendarDays, ChevronRight, Clock3, FileStack, GitCompareArrows, History, Radar, RefreshCw } from "lucide-react";
import { addDays, dateLabel, number } from "@/lib/commerce";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { reviewStateLabel, reviewTone } from "@/lib/reviews/presentation";
import type { RadarEvidence, RadarRow, RadarTiming, RadarView } from "@/lib/reviews/radar";
import { radarChannels, radarFilename, radarHref, radarParams, radarPaths, radarResultsAnchor, radarStates, type RadarChannel, type RadarFilter, type RadarLocation, type RadarState } from "@/lib/reviews/radar-location";
import { rangeLabel } from "../analysis/common";
import { Badge } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle } from "../ui";
import { ReviewDownload } from "./download";
import { PacketDraftBar, PacketPick, usePacketDraft, type PacketDraft } from "./packet-draft";

const evidence: Record<RadarEvidence, { label: string; tone: string }> = {
  changed: { label: "Dayanak değişti", tone: "amber" }, unverified: { label: "Dayanak kontrolü gerekli", tone: "red" },
  unrelated: { label: "İlgisiz aktarım", tone: "blue" }, same: { label: "Sürüm aynı", tone: "neutral" },
};
const timing: Record<RadarTiming, { label: string; tone: string }> = {
  overdue: { label: "Gecikti", tone: "red" }, today: { label: "Bugün", tone: "amber" }, soon: { label: "7 gün içinde", tone: "blue" },
  later: { label: "Daha sonra", tone: "neutral" }, none: { label: "Açık takip günü yok", tone: "neutral" },
};
const filterLabel: Record<RadarFilter, string> = { all: "Tüm dosyalar", changed: "Dayanağı değişen", overdue: "Geciken", today: "Bugün", soon: "Önümüzdeki 7 gün", unverified: "Kontrolü gerekli", unrelated: "İlgisiz aktarım", quiet: "Acil olmayan" };
const cards = [
  { key: "changed", icon: GitCompareArrows, note: "İlgili dayanak eklendi" }, { key: "overdue", icon: History, note: "Bugünden önce" },
  { key: "today", icon: Clock3, note: "Bugünün takipleri" }, { key: "soon", icon: CalendarDays, note: "Yarın ve sonraki 6 gün" },
] as const;
const channelLabel = (channel: RadarChannel) => channel === "all" ? "Tüm kanallar kapsamı" : channel === "any" ? "Her kapsam" : channel;

function RadarSearch({ view, move }: { view: RadarView; move: (p: RadarLocation) => void }) {
  const [q, setQ] = useState(view.filters.q), [state, setState] = useState(view.filters.state), [channel, setChannel] = useState(view.filters.channel);
  function submit(event: FormEvent) { event.preventDefault(); move({ ...view.filters, q: q.trim(), state, channel, page: 1 }); }
  return <form className="analysis-search control-search radar-search" aria-label="Radar filtreleri" onSubmit={submit}>
    <label className="field-label"><span>Dosya ara</span><input className="ledger-select" type="search" maxLength={80} value={q} placeholder="Dosya adı, kanal veya tarih…" onChange={(e) => setQ(e.target.value)} /></label>
    <label className="field-label"><span>Dosya durumu</span><select className="ledger-select" value={state} onChange={(e) => setState(e.target.value as RadarState)}>{radarStates.map((s) => <option key={s} value={s}>{s === "all" ? "Her durum" : reviewStateLabel[s]}</option>)}</select></label>
    <label className="field-label"><span>Kanal kapsamı</span><select className="ledger-select" value={channel} onChange={(e) => setChannel(e.target.value as RadarChannel)}>{radarChannels.map((c) => <option key={c} value={c}>{channelLabel(c)}</option>)}</select></label>
    <button className="button button-neutral" type="submit">Radarı filtrele</button>
  </form>;
}
function RadarFile({ row, view, boundary, picking }: { row: RadarRow; view: RadarView; boundary: DecisionBoundary; picking: PacketDraft }) {
  const links = radarPaths(boundary, row, view.head), day = row.timing === "none" ? null : row.due;
  return <li className="radar-row" data-evidence={row.evidence} data-timing={row.timing}>
    <div className="radar-file">
      <Link className="radar-file-name" href={links.detail} prefetch={false}><strong>{row.title}</strong><ArrowRight size={15} aria-hidden="true" /></Link>
      <small>{rangeLabel(row.period)} · {row.period.channel === "all" ? "Tüm kanallar" : row.period.channel}</small>
      <Badge tone={reviewTone[row.state]}>{reviewStateLabel[row.state]}</Badge>
    </div>
    <div className="radar-row-meta"><small>Dayanak</small><Badge tone={evidence[row.evidence].tone}>{evidence[row.evidence].label}</Badge>
      <span>v{row.version}{row.version !== view.head ? ` → v${view.head}` : ""}</span></div>
    <div className="radar-row-meta"><small>Takip günü</small><Badge tone={timing[row.timing].tone}>{timing[row.timing].label}</Badge>
      {day && <time dateTime={day}>{dateLabel(day, true)}</time>}</div>
    <div className="radar-row-actions">
      {links.proof && <Link href={links.proof} prefetch={false} className="button button-neutral button-compact" aria-label={`${row.title} sabit dayanak farkını aç`}><GitCompareArrows size={15} aria-hidden="true" /> Farkı aç</Link>}
      <Link className="text-link" href={links.pinned} prefetch={false} aria-label={`${row.title} sabit revizyon ${row.revision}`}><FileStack size={14} aria-hidden="true" /> Sabit r{row.revision}</Link>
      <PacketPick row={row} picking={picking} />
    </div>
  </li>;
}
export function ReviewRadarView({ view, boundary, move, reload }: { view: RadarView; boundary: DecisionBoundary; move: (p: RadarLocation) => void; reload: () => void }) {
  const { today, head, counts, filters, items, calendarCount } = view, picking = usePacketDraft(head);
  const next = addDays(today, 1), last = addDays(today, 7);
  const params = radarParams(filters); params.set("stamp", view.stamp);
  const activate = (attention: RadarFilter) => move({ ...filters, attention, page: 1 });
  const reset = `${radarHref(boundary)}#${radarResultsAnchor}`;
  return <>
    <section className="review-hero radar-hero" aria-label="Radar okuma kesimi">
      <div><span className="control-kicker"><Radar size={18} aria-hidden="true" /> İNCELEME RADARI</span>
        <h2>Değişen dayanak, yaklaşan takip.</h2>
        <p>Dosyaları açmadan ilgili defter değişikliklerini ve takip günlerini görün. Yeni sürüm, her dosyanın dayanağının değiştiği anlamına gelmez.</p>
        <button type="button" className="control-hero-link radar-refresh" onClick={reload}><RefreshCw size={15} aria-hidden="true" /> Radarı yenile</button>
      </div>
      <div className="radar-cut"><span className="radar-scan" aria-hidden="true"><Radar size={28} /></span><div>
        <small>{boundary.demo ? "SENTETİK ÖRNEK KESİMİ" : "GÜNCEL OKUMA KESİMİ"}</small><strong>{head ? `Defter v${head}` : "Defter boş"}</strong><time dateTime={today}>{dateLabel(today, true)} · TSİ</time>
      </div></div>
    </section>
    <section className="panel control-panel radar-summary" aria-label="Radar öncelikleri">
      <SectionTitle title="Öncelikler" caption={`${number(counts.all)} dosyanın tamamı · Aynı dosya birden fazla sayaca girebilir.`}><CalendarClock size={19} aria-hidden="true" /></SectionTitle>
      <div className="radar-metrics">{cards.map(({ key, icon: Icon, note }) => <button type="button" key={key} data-kind={key} aria-pressed={filters.attention === key}
        aria-label={`${filterLabel[key]}: ${number(counts[key])}`} onClick={() => activate(key)}>
        <Icon size={18} aria-hidden="true" /><strong>{number(counts[key])}</strong><ChevronRight size={15} aria-hidden="true" />
        <span>{filterLabel[key]}</span><small>{note}</small>
      </button>)}</div>
      <div className="radar-secondary" aria-label="Diğer radar filtreleri">{(["all", "unrelated", "unverified", "quiet"] as const).map((key) => <button type="button" key={key} aria-pressed={filters.attention === key} onClick={() => activate(key)}>{filterLabel[key]} <b>{number(counts[key])}</b></button>)}</div>
    </section>
    <section className="panel control-panel control-jump radar-results" id={radarResultsAnchor} tabIndex={-1} aria-label="Takip radarı kuyruğu">
      <SectionTitle title="Takip kuyruğu" caption="Önce değişen veya kontrolü gereken dayanaklar, ardından en yakın açık takipler."><FileStack size={18} aria-hidden="true" /></SectionTitle>
      <RadarSearch key={JSON.stringify(filters)} view={view} move={move} />
      <div className="radar-export-bar">
        <div role="status" className="radar-matches"><Badge tone="blue">{filterLabel[filters.attention]}</Badge><strong>{number(items.count)} eşleşme</strong><small>{number(calendarCount)} açık takip günü</small></div>
        <div className="radar-export-tools">
          <ReviewDownload key={`${view.stamp}:csv`} label="Radar CSV indir" filename={radarFilename(today, head, "csv", boundary)} params={params} boundary={boundary} source="radar-csv" reload={reload} />
          <ReviewDownload key={`${view.stamp}:ics`} label="Takvimi indir (.ics)" filename={radarFilename(today, head, "ics", boundary)} params={params} boundary={boundary} source="radar-ics" disabled={!calendarCount} reload={reload} />
        </div>
        <p>CSV tüm eşleşmeleri alır. Takvim yalnız açık takip tarihlerini ve dosya adlarını içerir; otomatik bildirim göndermez.</p>
      </div>
      {(items.count > 0 || picking.draft) && <PacketDraftBar picking={picking} boundary={boundary} />}
      {items.count ? <ul className="radar-files" aria-label="Eşleşen dosyalar">{items.items.map((row) => <RadarFile key={row.id} row={row} view={view} boundary={boundary} picking={picking} />)}</ul> :
        <EmptyState icon={FileStack} title={counts.all ? "Bu filtreyle takip yok" : "Henüz izlenecek dosya yok"}
          text={counts.all ? "Tüm dosyalara dönün veya arama, durum ve kanal kapsamını değiştirin." : "Takip radarı yalnız mevcut Kontrol Dosyalarını okur. İnceleme başlatmak için Kapanış Kontrolü’nde bir kesim seçin."}
          link={counts.all ? { href: reset, label: "Filtreleri temizle" } : { href: controlHref("close", boundary), label: "Kapanış Kontrolü’nü aç" }} />}
      <Pages result={items} label="Takip radarı" onPage={(page) => move({ ...filters, page })} />
      <details className="radar-guide">
        <summary>Radar nasıl okunur?</summary>
        <p><strong>Dayanak değişti:</strong> Dönem, kanal veya onların bağlı kaynaklarına yeni bir kayıt girdi. Toplam tutar değişmese bile fark olabilir. Fark bağlantısı gösterilen revizyonu ve defter sürümünü sabitler.</p>
        <p><strong>İlgisiz aktarım:</strong> Defter ilerledi, bu dosyanın ilgili kayıtları aynı. <strong>Sürüm aynı:</strong> Dosya ve defter aynı sürümde. <strong>Kontrolü gerekli:</strong> Saklanan kapsam veya kurallar karşılaştırmaya uygun değil.</p>
        <p><strong>7 gün:</strong> <time dateTime={next}>{dateLabel(next, true)}</time> – <time dateTime={last}>{dateLabel(last, true)}</time> (dahil). Tamamlanan dosyalar yeni dayanakla tekrar görünebilir fakat takip günü veya takvim kaydı almaz.</p>
        <p>Bu görünüm salt okunur. Takvim dosyası bir kopyadır; sonraki değişikliklerle eşitlenmez. Radar, ödeme teyidi veya muhasebe kapanışı değildir.</p>
      </details>
    </section>
  </>;
}
