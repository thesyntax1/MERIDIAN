"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Archive, ArrowRight, CalendarDays, ClipboardList, Download, FileClock, Fingerprint, History, LockKeyhole, MessageSquarePlus } from "lucide-react";
import { eventName } from "@/lib/analysis/source";
import { dateLabel, number } from "@/lib/commerce";
import type { DecisionBoundary } from "@/lib/decision/location";
import { exportMime } from "@/lib/meetings/export";
import { agendaAnchor, agendaHref, meetingApi, meetingHref, meetingParams, type MeetingFormat } from "@/lib/meetings/location";
import { actionHasDue, actionLabels, allowedActions, itemLabels, meetingLabels, meetingLimits, type AgendaItem, type ItemAction, type MeetingDetail } from "@/lib/meetings/model";
import { itemTiming, timingLabel } from "@/lib/meetings/view";
import { dueMax } from "@/lib/reviews/model";
import { packetHref } from "@/lib/reviews/packet-location";
import { rangeLabel } from "../analysis/common";
import { Badge } from "../control/common";
import { LedgerErrorNote } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { demoMeeting, meetingErrorText, useMeetingWriter, type Receipt } from "./client";

const reason = { period: "Dönem içi", sale_anchor: "Özgün satış", reversal_anchor: "Özgün iade", batch_line: "Hakediş satırı", batch_source: "Hakediş kaynağı", cost_coverage: "Maliyet kapsamı" } as const;
const stamp = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const tone = { open: "blue", waiting: "amber", resolved: "green" } as const;
const downloads = { txt: "Tutanak TXT indir", csv: "Gündem CSV indir", ics: "Takvim .ics indir" } as const;
function MeetingExports({ d, boundary }: { d: MeetingDetail; boundary: DecisionBoundary }) {
  const { invalidateWorkspace } = useWorkspace(), job = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<MeetingFormat | null>(null), [error, setError] = useState("");
  useEffect(() => () => job.current?.abort(), []);
  async function download(format: keyof typeof downloads) {
    if (job.current) return;
    const task = new AbortController(), { signal } = task; job.current = task; setBusy(format); setError("");
    const q = meetingParams({ id: d.id, revision: d.revision, format });
    const name = `meridian-inceleme-oturumu-${boundary.demo ? "ornek-" : ""}${d.id.slice(0, 8)}-r${d.revision}.${format}`;
    try {
      let blob: Blob;
      if (!boundary.workspace) {
        const r = await demoMeeting(q); if (r.kind !== "meeting-export") throw new Error("Oturum çıktısı okunamadı.");
        blob = new Blob([r.text], { type: exportMime[format] });
      } else {
        const r = await scopedClient(boundary.workspace, invalidateWorkspace)(`${meetingApi}?${q}`, { signal });
        blob = await r.blob();
      }
      if (!signal.aborted) downloadBlob(name, blob);
    } catch (e) { if (!signal.aborted) setError(meetingErrorText(e)); }
    finally { job.current = null; if (!signal.aborted) setBusy(null); }
  }
  return <div className="meeting-export">
    <div><strong>Revizyon {d.revision} çıktıları</strong><p className="meeting-caption">Tutanak notları içerir. CSV ve takvim notları içermez; takvim dışarıda otomatik güncellenmez.</p></div>
    <div className="meeting-actions">{(Object.keys(downloads) as (keyof typeof downloads)[]).filter((f) => f !== "ics" || d.items.some((a) => a.due !== null)).map((f) =>
      <button type="button" className={`button ${f === "txt" ? "button-primary" : "button-neutral"} button-compact`} key={f} onClick={() => void download(f)} disabled={busy !== null}>
        {f === "ics" ? <CalendarDays size={16} aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}{busy === f ? "Hazırlanıyor…" : downloads[f]}</button>)}</div>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
  </div>;
}
function AgendaEditor({ d, item, workspace, saved, cancel, reload }: { d: MeetingDetail; item?: AgendaItem; workspace: string; saved: (r: Receipt) => void; cancel: () => void; reload: () => void }) {
  const [action, setAction] = useState<ItemAction>("note"), [confirmed, setConfirmed] = useState(false), [note, setNote] = useState("");
  const today = d.today!, [due, setDue] = useState(item?.due && item.due > today ? item.due : today), writer = useMeetingWriter(workspace, saved), busy = writer.busy || writer.done;
  const field = useRef<HTMLSelectElement>(null), text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { (field.current ?? text.current)?.focus(); }, []);
  function submit(e: FormEvent) {
    e.preventDefault();
    const common = { id: d.id, revision: d.revision, note };
    if (item) void writer.write({ ...common, action, item: item.no, ...(actionHasDue(action) ? { due } : {}) });
    else if (confirmed) void writer.write({ ...common, action: "archive", confirm: true });
  }
  return <form className="meeting-form meeting-editor" aria-label={item ? `Gündem ${item.no} hareketi` : "Oturumu arşivleme"} onSubmit={submit}>
    {item && <label className="field-label"><span>Hareket türü</span><select ref={field} className="ledger-select" disabled={busy} value={action} onChange={(e) => setAction(e.target.value as ItemAction)}>{allowedActions[item.state].map((a) => <option key={a} value={a}>{actionLabels[a]}</option>)}</select></label>}
    {item && actionHasDue(action) && <label className="field-label"><span>Yeni takip günü</span><input className="ledger-select" type="date" min={today} max={dueMax(today)} value={due} onChange={(e) => setDue(e.target.value)} required disabled={busy} /></label>}
    <label className="field-label"><span>{item ? action === "resolve" ? "Karar notu" : "Hareket notu" : "Arşiv notu"}</span><textarea ref={text} className="ledger-select" rows={3} minLength={8} maxLength={meetingLimits.note} value={note} onChange={(e) => setNote(e.target.value)} required disabled={busy} /></label>
    {!item && <label className="meeting-confirm"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} disabled={busy} /><span>Oturumu salt okunur arşive almayı onaylıyorum. Bu işlem muhasebe kapanışı değildir.</span></label>}
    {item && action === "resolve" && <p className="meeting-caption">Karar kaydı bu gündem maddesinin takibini bitirir. Defter veya ödeme durumu değişmez.</p>}
    {writer.error && <div><LedgerErrorNote>{writer.error}</LedgerErrorNote><button type="button" className="button button-neutral button-compact" onClick={reload}>Güncel oturumu oku</button></div>}
    <div className="meeting-actions"><button type="submit" className="button button-primary" disabled={busy || (!item && !confirmed)}>{busy ? "Kaydediliyor…" : item ? "Hareketi kaydet" : "Arşivlemeyi onayla"}</button>
      <button type="button" className="button button-neutral" onClick={cancel} disabled={busy}>Vazgeç</button></div>
  </form>;
}
const agendaFilters = ["all", "open", "resolved"] as const;
const filterLabel = { all: "Tüm gündem", open: "Açık takip", resolved: "Karar kaydedilen" } as const;
export function MeetingDetailView({ d, boundary, saved, reload }: { d: MeetingDetail; boundary: DecisionBoundary; saved: (r: Receipt) => void; reload: () => void }) {
  const [filter, setFilter] = useState<typeof agendaFilters[number]>("all"), [editor, setEditor] = useState<number | "archive" | null>(null), [showHistory, setShow] = useState(8);
  const mutable = !!boundary.workspace && !d.pinned && d.state === "active", resolved = d.items.filter((a) => a.state === "resolved").length, open = d.items.length - resolved;
  const rows = filter === "all" ? d.items : d.items.filter((a) => (a.state === "resolved") === (filter === "resolved"));
  const live = meetingHref(boundary, { id: d.id });
  return <>
    <section className="meeting-hero meeting-detail-hero" aria-label="Oturum özeti"><div><span className="meeting-kicker"><ClipboardList size={18} aria-hidden="true" /> {d.pinned ? "SABİT TUTANAK" : boundary.demo ? "SALT OKUNUR ÖRNEK" : "ÖZEL İNCELEME OTURUMU"}</span>
      <h2>{d.title}</h2><p>{meetingLabels[d.state]} · Oturum r{d.revision} · Son hareket {stamp.format(new Date(d.at))} (İstanbul)</p>
      <div className="meeting-hero-tools"><Link href={packetHref(boundary, d.cut)} className="meeting-hero-link" prefetch={false}>Sabit paketi aç <ArrowRight size={15} aria-hidden="true" /></Link>
        <Link href={d.pinned ? live : meetingHref(boundary, { id: d.id, revision: d.revision })} className="meeting-hero-link secondary" prefetch={false}>{d.pinned ? "Güncel oturuma dön" : `Sabit tutanak r${d.revision}`} <ArrowRight size={15} aria-hidden="true" /></Link></div></div>
      <div className="meeting-hero-clock"><Fingerprint size={23} aria-hidden="true" /><small>PAKET DAYANAĞI</small><strong>Defter v{d.cut.version}</strong><span><code title={d.seal}>{d.seal.slice(0, 12)}</code> · {number(d.cut.pins.length)} dosya</span></div>
    </section>
    <section className="panel meeting-panel" aria-label="Gündem ilerlemesi ve çıktılar"><SectionTitle title="Gündem ilerlemesi" caption="Buradaki kararlar yalnız inceleme takibini değiştirir; finans defterine işlenmez."><FileClock size={18} aria-hidden="true" /></SectionTitle>
      <dl className="meeting-kpis meeting-detail-kpis">{([ ["Toplam gündem", d.items.length, "neutral"], ["Açık takip", open, "blue"], ["Kaynak bekliyor", d.items.filter((x) => x.state === "waiting").length, "amber"], ["Karar kaydedildi", resolved, "green"] ] as const).map(([label, value, color]) => <div key={label} data-tone={color}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl>
      <MeetingExports d={d} boundary={boundary} />
    </section>
    <div className="meeting-detail-layout">
      <section className="panel meeting-panel" aria-label="Oturumun gündem maddeleri"><SectionTitle title="Gündem maddeleri" caption="Gündem numarası ve sabit dayanak, sonraki defter sürümlerinden etkilenmez."><ClipboardList size={18} aria-hidden="true" /></SectionTitle>
        <div className="analysis-filters meeting-padded meeting-agenda-filter" role="group" aria-label="Gündem filtresi">{agendaFilters.map((f) => <button type="button" key={f} aria-pressed={f === filter} disabled={editor !== null} onClick={() => setFilter(f)}>{filterLabel[f]} <b>{f === "all" ? d.items.length : f === "open" ? open : resolved}</b></button>)}</div>
        {rows.length ? <ol className="meeting-agenda">{rows.map((a) => {
          const p = a.proof, timing = d.today && a.due ? itemTiming(a.due, d.today) : null;
          return <li key={a.no} className="meeting-card meeting-focus" id={agendaAnchor(a.no)} tabIndex={-1} data-state={a.state}>
            <header><span className="meeting-num" aria-label={`Gündem ${a.no}`}>{String(a.no).padStart(2, "0")}</span><div><h3>{p ? p.id : a.title}</h3>
              <p>{p && `${a.title} · `}Dosya r{a.pin.revision} · {rangeLabel(a.period)} · {a.period.channel === "all" ? "Tüm kanallar" : a.period.channel}</p></div><Badge tone={tone[a.state]}>{itemLabels[a.state]}</Badge></header>
            {p && <div className="meeting-proof"><strong>{eventName[p.kind]} · {p.channel} · {dateLabel(p.on, true)}</strong><span>{p.change === "imported" ? "Yeni aktarım" : "Eski bağlam"} · {reason[p.reason]}</span><small>{p.origin.file} · kayıt {number(p.origin.row)} · v{p.version}</small></div>}
            <div className="meeting-card-foot"><div><CalendarDays size={16} aria-hidden="true" />{a.due ? <time dateTime={a.due}>{dateLabel(a.due, true)}</time> : "Açık takip günü yok"}{timing && <Badge tone={timing === "overdue" ? "amber" : "neutral"}>{timingLabel[timing]}</Badge>}</div>
              <TextLink href={agendaHref(boundary, d, a)}>{p ? "Sabit dayanak kaydını aç" : "Sabit dosyayı aç"}</TextLink></div>
            {mutable && editor !== a.no && <button className="button button-neutral button-compact" type="button" disabled={editor !== null} onClick={() => setEditor(a.no)} aria-label={`Gündem ${a.no} hareket ekle`}><MessageSquarePlus size={15} aria-hidden="true" /> Hareket ekle</button>}
            {mutable && editor === a.no && <AgendaEditor key={a.no} d={d} item={a} workspace={boundary.workspace!} saved={saved} reload={reload} cancel={() => setEditor(null)} />}
          </li>;
        })}</ol> : <EmptyState icon={ClipboardList} title="Bu filtrede gündem yok" text="Tüm gündemi seçerek sabit maddeleri görebilirsiniz." />}
      </section>
      <div className="meeting-stack">
        <section className="panel meeting-panel" aria-label="Oturum hareket geçmişi"><SectionTitle title="Hareket geçmişi" caption="Her hareket kendi revizyonuyla saklanır."><History size={18} aria-hidden="true" /></SectionTitle>
          <ol className="meeting-history">{d.events.slice(0, showHistory).map((e) => <li key={e.revision}><time dateTime={e.at}>{stamp.format(new Date(e.at))}</time>
            <strong>{e.action === "archive" ? "Oturum arşivlendi" : actionLabels[e.action]} {e.item !== null && <span>· Gündem {e.item}</span>}</strong>
            {e.outcome && <small>{itemLabels[e.outcome.state]}{e.outcome.due && ` · ${dateLabel(e.outcome.due, true)}`}</small>}
            <p>{e.note}</p><TextLink href={meetingHref(boundary, { id: d.id, revision: e.revision })}>Tutanak r{e.revision}</TextLink></li>)}</ol>
          {d.events.length > showHistory && <div className="meeting-padded meeting-foot"><button className="button button-neutral" type="button" onClick={() => setShow((n) => n + 8)}>Daha eski hareketleri göster</button></div>}
        </section>
        <section className="panel meeting-panel" aria-label="Oturum arşivi"><SectionTitle title="Oturum arşivi" caption={d.state === "archived" ? "Arşiv salt okunur. Sabit bağlantılar ve indirmeler açık kalır." : "Bütün açık maddelere karar kaydedilince arşive alınabilir."}><Archive size={18} aria-hidden="true" /></SectionTitle>
          <div className="meeting-padded meeting-archive-box">{mutable ? editor === "archive" ? <AgendaEditor d={d} workspace={boundary.workspace!} saved={saved} reload={reload} cancel={() => setEditor(null)} /> :
            <><button type="button" className="button button-neutral" disabled={open !== 0 || editor !== null} onClick={() => setEditor("archive")}><Archive size={16} aria-hidden="true" /> Oturumu arşivle</button>{open > 0 && <p className="meeting-caption">{number(open)} açık madde kaldı.</p>}</>
            : <span className="meeting-readonly"><LockKeyhole size={16} aria-hidden="true" /> {d.pinned || d.state === "archived" ? "Salt okunur revizyon" : "Sentetik örnek; yazma kapalı"}</span>}</div>
        </section>
      </div>
    </div>
  </>;
}
