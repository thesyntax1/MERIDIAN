"use client";

import { useState, type FormEvent } from "react";
import { ArrowDown, BookmarkPlus, FilePlus2, Fingerprint, ListChecks, PackageCheck, Search, Trash2 } from "lucide-react";
import { eventName } from "@/lib/analysis/source";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { agendaKey, meetingLimits, type AgendaRef } from "@/lib/meetings/model";
import { istanbulDay } from "@/lib/purchases/model";
import { dueMax } from "@/lib/reviews/model";
import type { PacketView } from "@/lib/reviews/packet";
import { packetHref, packetParams, type PacketCut } from "@/lib/reviews/packet-location";
import { rangeLabel } from "../analysis/common";
import { Badge } from "../control/common";
import { LedgerErrorNote, Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { useMeetingRead, useMeetingWriter, type Receipt } from "./client";

type Picked = { ref: AgendaRef; label: string; context: string };
const sampleDay = "2026-11-18";
export function MeetingDraftView({ cut, boundary, saved }: { cut: PacketCut; boundary: DecisionBoundary; saved: (r: Receipt) => void }) {
  const [selected, setSelected] = useState<Picked[]>([]), [page, setPage] = useState(1), [q, setQ] = useState(""), [input, setInput] = useState("");
  const [title, setTitle] = useState(""), [note, setNote] = useState(""), [confirmed, setConfirmed] = useState(false);
  const day = boundary.demo ? sampleDay : istanbulDay(), [due, setDue] = useState(day);
  const { view, pending, error, reload } = useMeetingRead<PacketView>("packet", packetParams({ ...cut, q, page }).toString(), boundary.workspace);
  const writer = useMeetingWriter(boundary.workspace, saved), busy = !!(writer.busy || writer.done), maxed = selected.length >= meetingLimits.items;
  function add(x: Picked) { setSelected((rows) => rows.some((r) => agendaKey(r.ref) === agendaKey(x.ref)) ? rows.filter((r) => agendaKey(r.ref) !== agendaKey(x.ref)) : rows.length < meetingLimits.items ? [...rows, x] : rows); }
  const has = (ref: AgendaRef) => selected.some((r) => agendaKey(r.ref) === agendaKey(ref));
  function search(e: FormEvent) { e.preventDefault(); setQ(input.trim()); setPage(1); }
  function submit(e: FormEvent) {
    e.preventDefault(); if (!view || !confirmed || !selected.length) return;
    void writer.write({ action: "create", source: { ...view.cut, seal: view.seal }, refs: selected.map((x) => x.ref), title, note, due, confirm: true });
  }
  return <>
    <section className="meeting-hero meeting-hero-small" aria-label="Gündemin paket dayanağı"><div><span className="meeting-kicker"><PackageCheck size={18} aria-hidden="true" /> SABİT PAKETTEN GÜNDEM</span>
      <h2>Takip edilecek maddeleri seç.</h2><p>Dosyanın tamamını ya da belirli bir kayıtla bağını seçin. Aynı kayıt farklı dosyalara bağlıysa her bağ ayrı gündem maddesi olabilir.</p>
      <LinkToDraft /></div><div className="meeting-hero-clock"><Fingerprint size={23} aria-hidden="true" /><small>DEĞİŞMEYEN KAYNAK</small><strong>Defter v{cut.version}</strong>
        <span>{number(cut.pins.length)} sabit dosya {view && <>· <code title={view.seal}>{view.seal.slice(0, 12)}</code></>}</span></div></section>
    <div className="meeting-draft-layout">
      <div className="meeting-stack">
      <section className="panel meeting-panel" aria-label="Sabit dosya seçimi"><SectionTitle title="Dosyaları seç" caption="Fark kaydı bulunmasa da dosya için takip açabilirsiniz."><FilePlus2 size={18} aria-hidden="true" /></SectionTitle>
        {pending ? <div className="ledger-loading" role="status">Sabit paket okunuyor…</div> : error ? <div className="meeting-padded"><LedgerErrorNote>{error}</LedgerErrorNote><button type="button" className="button button-neutral" onClick={reload}>Paketi yeniden oku</button></div> : view && <ul className="meeting-choices">
          {view.files.map(({ entry: f }) => { const ref = { file: f.id }, checked = has(ref); return <li key={f.id}>
            <label className="meeting-choice" data-picked={checked}><input type="checkbox" checked={checked} disabled={busy || (maxed && !checked)} onChange={() => add({ ref, label: f.title, context: `Dosya r${f.revision}` })} aria-label={`${f.title} dosyasını gündeme al`} />
              <div><strong>{f.title}</strong><small>r{f.revision} · {rangeLabel(f.period)} · {f.period.channel === "all" ? "Tüm kanallar" : f.period.channel}</small></div></label></li>; })}</ul>}
      </section>
      <section className="panel meeting-panel" aria-label="Dayanak seçimi"><SectionTitle title="Belirli dayanakları seç" caption="Arama ve sayfa değişse de seçtiğiniz maddeler bu taslakta kalır."><Search size={18} aria-hidden="true" /></SectionTitle>
        <form className="meeting-padded meeting-filter-form" aria-label="Gündem dayanak araması" onSubmit={search}><label className="field-label"><span>Dayanak ara</span><input type="search" className="ledger-select" value={input} maxLength={80} onChange={(e) => setInput(e.target.value)} placeholder="Olay, kanal veya kaynak dosyası" /></label><button className="button button-neutral" type="submit" disabled={busy}>Dayanakları ara</button></form>
        {view && <><p className="meeting-caption meeting-padded" role="status">{number(view.items.count)} eşleşen dayanak</p>
          {view.items.count ? <ul className="meeting-candidates">{view.items.items.map((r) => <li key={r.number}><div><strong>{r.id}</strong><small>{eventName[r.kind]} · {r.channel} · {dateLabel(r.date, true)} · {r.origin.file} / {r.origin.row}</small></div>
            <ul className="meeting-choices">{r.uses.map((use) => { const f = view.files[use.file - 1].entry, ref = { file: f.id, event: { id: r.id, kind: r.kind, channel: r.channel } }, checked = has(ref);
              return <li key={f.id}><label className="meeting-choice" data-picked={checked}><input type="checkbox" checked={checked} disabled={busy || (maxed && !checked)} onChange={() => add({ ref, label: r.id, context: f.title })} aria-label={`${r.id} · ${f.title} dayanağını gündeme al`} />
                <div><strong>{f.title}</strong><small>Dosya r{f.revision} · {use.change === "imported" ? "Yeni aktarım" : "Eski bağlam"}</small></div></label></li>; })}</ul></li>)}</ul>
            : <EmptyState icon={Search} title="Eşleşen dayanak yok" text="Arama terimini değiştirin veya dosya seviyesinde bir madde seçin." />}
          <Pages label="Gündem dayanağı" result={view.items} onPage={setPage} /></>}
      </section></div>
      <section className="panel meeting-panel meeting-compose" id="gundem-taslagi" aria-label="Gündem taslağı"><SectionTitle title="Gündem taslağı" caption="Sıra sabit dosya ve olay kimliğinden üretilir."><ListChecks size={18} aria-hidden="true" /></SectionTitle>
        <div className="meeting-padded"><div className="meeting-picks-status" role="status"><strong>{number(selected.length)} / {meetingLimits.items} madde seçildi</strong>{maxed && <Badge tone="amber">Gündem dolu</Badge>}</div>
        {selected.length ? <ul className="meeting-picks">{selected.map((x) => <li key={agendaKey(x.ref)}><div><strong>{x.label}</strong><small>{x.context}</small></div><button type="button" className="icon-button meeting-remove" disabled={busy} onClick={() => add(x)} aria-label={`${x.label} · ${x.context} seçimini kaldır`}><Trash2 size={16} aria-hidden="true" /></button></li>)}</ul> : <p className="meeting-caption">Başlamak için bir dosya veya dayanak işaretleyin.</p>}
        {boundary.demo ? <div className="meeting-aside"><strong>Örnek taslak kaydedilmez.</strong><p>Seçim akışını deneyebilir veya özel alanda kendi sabit paketinizle oturum açabilirsiniz.</p><TextLink href="/calisma-alani">Özel çalışma alanı</TextLink></div> :
        <form className="meeting-form" aria-label="İnceleme oturumunu oluştur" onSubmit={submit}>
          <label className="field-label"><span>Oturum adı</span><input className="ledger-select" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Örn. Kasım hakediş takibi" minLength={4} maxLength={meetingLimits.title} required disabled={busy} /></label>
          <label className="field-label"><span>İlk takip günü</span><input className="ledger-select" type="date" value={due} min={day} max={dueMax(day)} required disabled={busy} onChange={(e) => setDue(e.target.value)} /></label>
          <p className="meeting-caption">İlk tarih tüm maddelere atanır; sonra ayrı ayrı değiştirilebilir.</p>
          <label className="field-label"><span>İlk gündem notu</span><textarea className="ledger-select" value={note} onChange={(e) => setNote(e.target.value)} rows={3} minLength={8} maxLength={meetingLimits.note} required disabled={busy} /></label>
          <label className="meeting-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} /><span>Bu oturumun yalnızca bu sabit paketi izlediğini; defteri, dosya revizyonlarını veya ödemeyi değiştirmediğini onaylıyorum.</span></label>
          {writer.error && <LedgerErrorNote>{writer.error}</LedgerErrorNote>}
          <button type="submit" className="button button-primary" disabled={!view || !confirmed || !selected.length || busy}><BookmarkPlus size={16} aria-hidden="true" /> {busy ? "Oturum kaydediliyor…" : "İnceleme oturumu oluştur"}</button>
        </form>}
        <div className="meeting-foot"><TextLink href={packetHref(boundary, cut)}>Sabit pakete dön</TextLink></div></div>
      </section>
    </div>
  </>;
}
function LinkToDraft() { return <a className="meeting-hero-link" href="#gundem-taslagi">Gündem taslağına geç <ArrowDown size={15} aria-hidden="true" /></a>; }
