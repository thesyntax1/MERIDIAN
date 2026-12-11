"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, BookOpenCheck, Copy, Fingerprint, GitCompareArrows, Layers3, LockKeyhole, PackageOpen, Printer } from "lucide-react";
import { eventName } from "@/lib/analysis/source";
import { dateLabel, number } from "@/lib/commerce";
import { checkLabels, checkStates } from "@/lib/control/close";
import type { DecisionBoundary } from "@/lib/decision/location";
import { meetingDraftHref } from "@/lib/meetings/location";
import { reviewHref } from "@/lib/reviews/location";
import type { PacketFile, PacketRecord, PacketView } from "@/lib/reviews/packet";
import { packetFilename, packetHref, packetIndexAnchor, packetIndexFilters, packetParams, packetProofHref, type PacketIndexFilter, type PacketLocation } from "@/lib/reviews/packet-location";
import { reviewStateLabel, reviewTone } from "@/lib/reviews/presentation";
import { radarHref } from "@/lib/reviews/radar-location";
import { workbenchHref } from "@/lib/reviews/workbench-location";
import { rangeLabel } from "../analysis/common";
import { Badge, cash, shown } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { ReviewDownload } from "./download";

const states = { changed: ["Dayanak değişti", "amber"], unrelated: ["İlgisiz aktarım", "blue"], same: ["Sürüm aynı", "neutral"] } as const;
const labels: Record<PacketIndexFilter, string> = { all: "Tüm kayıtlar", shared: "Ortak kayıtlar", mixed: "Karma rol" };
const reasonLabel = { period: "Dönem içi", sale_anchor: "Özgün satış", reversal_anchor: "Özgün iade", batch_line: "Hakediş satırı", batch_source: "Hakediş kaynağı", cost_coverage: "Maliyet kapsamı" } as const;

export function PacketGuide({ boundary }: { boundary: DecisionBoundary }) {
  return <section className="panel control-panel" aria-label="İnceleme paketi hazırlama"><EmptyState icon={PackageOpen} title="Önce radardan dosyaları seçin"
    text="Bir veya daha fazla dosyayı seçin. Paket, o revizyonları aynı defter sürümünde karşılaştırır ve ortak dayanakları tekilleştirir. Seçim, dosya hareketi kaydetmez."
    link={{ href: radarHref(boundary), label: "Takip radarına git" }} /></section>;
}
function PacketTools({ view, boundary }: { view: PacketView; boundary: DecisionBoundary }) {
  const [manual, setManual] = useState(""), [copied, setCopied] = useState(false), field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (manual) { field.current?.focus({ preventScroll: true }); field.current?.select(); } }, [manual]);
  async function copy() {
    const value = new URL(packetHref(boundary, view.cut), location.origin).href;
    try { await navigator.clipboard.writeText(value); setManual(""); setCopied(true); }
    catch { setCopied(false); if (manual === value) { field.current?.focus(); field.current?.select(); } else setManual(value); }
  }
  return <div className="packet-tools">
    <div><strong>Sabit paylaşım ve indirme</strong><p>ZIP tüm paketi içerir; yazdırma ekrandaki görünümü alır. Günlük notları ve aktörler pakete girmez.</p></div>
    <div className="packet-buttons">
      <button type="button" className="button button-neutral button-compact" onClick={() => void copy()}><Copy size={15} aria-hidden="true" /> Bağlantıyı kopyala</button>
      <button type="button" className="button button-neutral button-compact" onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> Yazdır</button>
      <ReviewDownload label="Paket ZIP indir" filename={packetFilename(view.cut, view.seal, boundary)} params={packetParams(view.cut)} boundary={boundary} source="packet" />
      <Link href={workbenchHref({ cut: view.cut, boundary })} prefetch={false} className="button button-neutral button-compact">Atölyede aç <ArrowRight size={15} aria-hidden="true" /></Link>
      <Link href={meetingDraftHref(boundary, view.cut)} prefetch={false} className="button button-neutral button-compact">Gündem oluştur <ArrowRight size={15} aria-hidden="true" /></Link>
    </div>
    {copied && <p role="status" className="packet-copy-ok">Sabit bağlantı kopyalandı.</p>}
    {manual && <label className="packet-copy-field field-label"><span>Sabit bağlantıyı kopyalayın</span><input ref={field} className="ledger-select" value={manual} readOnly onFocus={(e) => e.currentTarget.select()} /></label>}
  </div>;
}
function AmountPair({ label, before, after }: { label: string; before: number | null; after: number | null }) {
  return <div className="packet-amount" aria-label={label}><span>{label}</span><div><strong><span className="sr-only">Önce: </span>{before === null ? "Kayıt yok" : cash(before)}</strong><ArrowRight size={15} aria-hidden="true" /><strong><span className="sr-only">Sonra: </span>{after === null ? "Kayıt yok" : cash(after)}</strong></div></div>;
}
function PacketFileCard({ file, boundary, version }: { file: PacketFile; boundary: DecisionBoundary; version: number }) {
  const { entry: e, base, compared, controls, state } = file, pin = { id: e.id, revision: e.revision }, [label, tone] = states[state];
  const changedChecks = controls.filter((c) => c.changed).length;
  return <li className="packet-file" data-state={state}>
    <div className="packet-file-head"><span className="packet-file-no" aria-label={`Dosya ${file.number}`}>{String(file.number).padStart(2, "0")}</span><div>
      <h3>{e.title}</h3><p>{rangeLabel(e.period)} · {e.period.channel === "all" ? "Tüm kanallar" : e.period.channel} · r{e.revision} / v{base.version} → v{version}</p></div>
      <div className="packet-file-badges"><Badge tone={tone}>{label}</Badge><Badge tone={reviewTone[e.state]}>{reviewStateLabel[e.state]}</Badge></div>
    </div>
    <div className="packet-amounts"><AmountPair label="Kayıtlı sonuç" before={base.result} after={compared.result} /><AmountPair label="Banka kaydı" before={base.bank} after={compared.bank} />
      <div className="packet-amount"><span>İlişkili fark</span><div><strong>{number(file.imported)} yeni</strong><strong>{number(file.context)} eski bağlam</strong><strong>{number(file.shared)} ortak</strong></div></div></div>
    <div className="packet-file-links"><TextLink href={reviewHref(boundary, pin)}>Sabit dosya r{pin.revision}</TextLink><TextLink href={packetProofHref(boundary, pin, version)}>Sabit farkı aç</TextLink>
      <span>{e.due ? <>O revizyonda takip <time dateTime={e.due}>{dateLabel(e.due, true)}</time></> : "O revizyonda açık takip yok"}</span></div>
    <details className="packet-checks"><summary>Yedi kontrol · {number(changedChecks)} değişti</summary>
      <ul className="review-diff-checks">{controls.map(({ before, after, changed }) => <li key={before.key} data-changed={changed}><div><strong>{checkLabels[before.key]}</strong>{changed && <Badge tone="amber">Değişti</Badge>}</div>
        {[before, after].map((c, i) => <span key={i}><small>{i ? "Sonra" : "Önce"} · {checkStates[c.state]}</small><strong>{shown(c.count)}{c.amount !== null ? ` · ${cash(c.amount)}` : ""}</strong></span>)}</li>)}</ul>
    </details>
  </li>;
}
function PacketSearch({ value, submit }: { value: string; submit: (q: string) => void }) {
  const [q, set] = useState(value);
  function search(e: FormEvent) { e.preventDefault(); submit(q.trim()); }
  return <form className="analysis-search control-search review-diff-search" aria-label="Paket dayanak araması" onSubmit={search}>
    <label className="field-label"><span>Olay veya kaynak ara</span><input type="search" className="ledger-select" value={q} maxLength={80} onChange={(e) => set(e.target.value)} placeholder="Örn. BK-W15-ZERO, ekstre veya dosya adı" /></label>
    <button type="submit" className="button button-neutral">Dayanakları filtrele</button>
  </form>;
}
function RecordRow({ row, view, boundary }: { row: PacketRecord; view: PacketView; boundary: DecisionBoundary }) {
  return <li className="packet-record" data-shared={row.uses.length > 1}><div className="packet-record-title"><strong>{row.id}</strong>
    <small>{eventName[row.kind]} · {row.channel} · {dateLabel(row.date, true)}</small><small>{row.origin.file} · kayıt {row.origin.row} · v{row.version}</small>
    {row.mixed ? <Badge tone="amber">Karma rol</Badge> : row.uses.length > 1 && <Badge tone="green">Ortak</Badge>}</div>
    <ul className="packet-members" aria-label="Kayıtla ilişkili dosyalar">{row.uses.map((u) => {
      const f = view.files[u.file - 1].entry, kind = u.change === "imported" ? "Yeni aktarım" : "Eski bağlam";
      return <li key={u.file}><Link prefetch={false} className="packet-member" scroll={false} href={packetProofHref(boundary, { id: f.id, revision: f.revision }, view.cut.version, { record: row, change: u.change, page: u.page })}
        aria-label={`Dosya ${u.file}: ${f.title}, ${kind}, sabit fark kaydını aç`}><span>Dosya {u.file}</span><Badge tone={u.change === "imported" ? "amber" : "blue"}>{kind}</Badge><small>{reasonLabel[u.reason]}</small><ArrowRight size={14} aria-hidden="true" /></Link></li>;
    })}</ul>
  </li>;
}
export function ReviewPacketView({ view, boundary, move }: { view: PacketView; boundary: DecisionBoundary; move: (p: PacketLocation) => void }) {
  const { cut, counts, items, index, q, seal } = view;
  return <>
    <section className="review-hero packet-hero" aria-label="Paketin sabit kesimi"><div><span className="control-kicker"><PackageOpen size={18} aria-hidden="true" /> {boundary.demo ? "SENTETİK ÖRNEK PAKET" : "SALT OKUNUR İNCELEME PAKETİ"}</span>
      <h2>Birden fazla dosya, tek sabit okuma.</h2><p>Her dosya kendi dönemi ve kanalında okunur. Seçilen revizyonlar ve karşılaştırma sürümü, yeni aktarımla değişmez.</p>
      <a href={`#${packetIndexAnchor}`} className="control-hero-link">Dayanak indeksine geç <ArrowDown size={15} aria-hidden="true" /></a>
    </div><div className="packet-seal"><span><LockKeyhole size={16} aria-hidden="true" /> SABİT KESİM</span><strong>Defter v{cut.version}</strong><span title={seal}><Fingerprint size={15} aria-hidden="true" /> <code>{seal.slice(0, 12)}</code></span></div></section>
    <section className="panel control-panel" aria-label="Paket özeti"><SectionTitle title="Paket özeti" caption={`${number(counts.links)} dosya-kayıt bağı. Bir kayıt, birden fazla dosyada farklı rol oynayabilir.`}><Layers3 size={18} aria-hidden="true" /></SectionTitle>
      <dl className="packet-kpis">{([ ["Sabit dosya", counts.files], ["Dayanağı değişen", counts.changed], ["Tekil fark kaydı", counts.all], ["Ortak kayıt", counts.shared] ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl>
      <PacketTools key={seal} view={view} boundary={boundary} />
    </section>
    <section className="panel control-panel" aria-label="Paketteki dosyalar"><SectionTitle title="Dosya kesimleri" caption="Tutarlar ayrı okunur; çakışan dönem veya kanallar toplanmaz. Kayıt yok ile belgeli sıfır farklıdır."><GitCompareArrows size={18} aria-hidden="true" /></SectionTitle>
      <ol className="packet-files">{view.files.map((file) => <PacketFileCard key={`${file.entry.id}:${file.entry.revision}`} file={file} boundary={boundary} version={cut.version} />)}</ol>
    </section>
    <section className="panel control-panel control-jump" id={packetIndexAnchor} tabIndex={-1} aria-label="Paket dayanak indeksi"><SectionTitle title="Dayanak indeksi" caption="Aynı olay türü, kanal ve kimliğe sahip kayıt bir kez görünür. Dosya bağlantılarında o kesimdeki rolü korunur."><BookOpenCheck size={18} aria-hidden="true" /></SectionTitle>
      <div className="radar-secondary packet-index-filters" role="group" aria-label="Dayanak ilişkisi">{packetIndexFilters.map((f) => <button key={f} type="button" aria-pressed={f === index} onClick={() => move({ ...cut, index: f, q })}>{labels[f]} <b>{number(counts[f])}</b></button>)}</div>
      <PacketSearch key={q} value={q} submit={(text) => move({ ...cut, index, q: text })} />
      <p className="packet-index-note" role="status">{number(items.count)} eşleşme · <strong>Karma rol:</strong> aynı kayıt bir dosyada yeni aktarım, diğerinde eski bağlam.</p>
      {items.count ? <ul className="packet-records">{items.items.map((row) => <RecordRow key={row.number} row={row} view={view} boundary={boundary} />)}</ul>
        : <EmptyState icon={Layers3} title={counts.all ? "Bu filtreyle dayanak yok" : "Paket fark kaydı içermiyor"} text={counts.all ? "Tüm kayıtları seçin veya arama terimini değiştirin." : "Seçili revizyonlarda bu kesime göre ilgili kayıt eklenmemiş."} />}
      <Pages result={items} label="Paket dayanağı" onPage={(page) => move({ ...cut, index, q, page })} />
    </section>
  </>;
}
