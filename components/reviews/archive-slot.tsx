"use client";

import { useRef, useState, type DragEvent } from "react";
import { ArrowRight, CircleCheck, FileArchive, Fingerprint, LockKeyhole, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { meetingDraftHref } from "@/lib/meetings/location";
import type { SourceMatch, VerifiedPacket } from "@/lib/reviews/packet-verify";
import { archiveMode, verificationLabels, verificationReceipt, type Verification } from "@/lib/reviews/workbench-export";
import { rangeLabel } from "../analysis/common";
import { Badge } from "../control/common";
import { LedgerErrorNote } from "../ledger/common";
import { TextLink } from "../ui";
import { downloadBlob } from "../workspace";

export type WorkshopSide = "A" | "B";
export type SourceState = { kind: "checking" } | { kind: "done"; match: SourceMatch } | { kind: "error"; message: string };
export type ArchiveSlotState = { owner?: string } & ({ kind: "loading"; name: string } | { kind: "error"; message: string }
  | { kind: "ready"; name: string; packet: VerifiedPacket; source?: SourceState });
export const slotVerification = (slot: Extract<ArchiveSlotState, { kind: "ready" }>): Verification => slot.source?.kind === "done" ? slot.source.match : "local";
export const workshopText = (r: { filename: string; text: string }) => downloadBlob(r.filename, new Blob([r.text], { type: "text/plain;charset=utf-8" }));
function mebibytes(bytes: number) { return bytes < 1024 * 1024 ? `${number(Math.max(1, Math.round(bytes / 1024)))} KiB` : `${(bytes / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MiB`; }

function ArchiveInfo({ slot, access, recheck }: { slot: Extract<ArchiveSlotState, { kind: "ready" }>; access: boolean; recheck: () => void }) {
  const { packet, source } = slot, { manifest: m } = packet, result = slotVerification(slot);
  return <>
    <div className="workshop-archive-stamp" role="status"><CircleCheck size={19} aria-hidden="true" /><div><strong>Yerel denetim tamamlandı</strong>
      <p>{archiveMode(packet)} · Defter v{m.cut.version} · {mebibytes(packet.bytes)}</p></div><code title={m.seal}>{m.seal.slice(0, 12)}</code></div>
    <dl className="workshop-archive-kpis"><div><dt>Dosya</dt><dd>{number(m.counts.files)}</dd></div><div><dt>Fark kaydı</dt><dd>{number(m.counts.all)}</dd></div><div><dt>Ortak</dt><dd>{number(m.counts.shared)}</dd></div><div><dt>Dosya bağı</dt><dd>{number(m.counts.links)}</dd></div></dl>
    <details className="workshop-inspect"><summary>Arşiv içeriği ve SHA-256</summary><dl className="workshop-hashes"><div><dt>ZIP</dt><dd><code>{packet.zipSha}</code></dd></div>
      {m.members.map((f) => <div key={f.name}><dt>{f.name} · {mebibytes(f.bytes)}</dt><dd><code>{f.sha256}</code></dd></div>)}</dl>
      <ol className="workshop-loaded-files">{packet.files.map((f) => <li key={f.id}><strong>{f.title}</strong>
        <small>r{f.revision} · v{f.baseVersion} → v{m.cut.version} · {rangeLabel(f.period)} · {f.period.channel === "all" ? "Tüm kanallar" : f.period.channel}{f.due ? ` · Takip ${dateLabel(f.due, true)}` : ""}</small></li>)}</ol></details>
    <div className="workshop-source">
      <div className="workshop-source-caption"><ShieldCheck size={17} aria-hidden="true" /><div><strong>Kaynak eşleştirme</strong>
        <p>{m.boundary.demo ? "Aynı sentetik kesim yeniden üretilir." : access ? "Aynı sabit kesim yetkili defterden okunur. ZIP sunucuya gönderilmez." : "Bu özel paket için çalışma alanıyla eşleşen oturum gerekir."}</p></div></div>
      {source?.kind === "done" && <p className={result === "different" ? "workshop-source-warning" : "workshop-source-ok"} role="status">{verificationLabels[result]}.</p>}
      {source?.kind === "error" && <LedgerErrorNote>{source.message}</LedgerErrorNote>}
      <div className="workshop-buttons">
        {access ? <button className="button button-neutral button-compact" type="button" onClick={recheck} disabled={source?.kind === "checking"}><Fingerprint size={15} aria-hidden="true" /> {source?.kind === "checking" ? "Kaynak okunuyor…" : "Kaynakla eşleştir"}</button>
          : <TextLink href="/calisma-alani">Oturumu aç</TextLink>}
        <button className="button button-neutral button-compact" type="button" onClick={() => workshopText(verificationReceipt(packet, result))}>Doğrulama fişi indir</button>
        {access && <TextLink href={m.path}>Sabit paketi aç</TextLink>}
        {access && (result === "exact" || result === "content") && <TextLink href={meetingDraftHref(m.boundary, m.cut)}>Kaynaktan gündem oluştur</TextLink>}
      </div>
    </div>
  </>;
}
export function ArchiveSlot({ side, slot, select, clear, access, recheck }: { side: WorkshopSide; slot: ArchiveSlotState | null;
  select: (files: FileList | null) => void; clear: () => void; access: boolean; recheck: () => void }) {
  const input = useRef<HTMLInputElement>(null), pick = useRef<HTMLButtonElement>(null), [dragging, setDragging] = useState(false), loading = slot?.kind === "loading";
  const drop = (e: DragEvent) => { e.preventDefault(); setDragging(false); select(e.dataTransfer.files); };
  return <section className="panel workshop-slot" aria-label={`${side} paketi`}>
    <header><span className="workshop-slot-letter" data-side={side}>{side}</span><div><h3>{side === "A" ? "Önceki paket" : "Sonraki paket"}</h3><p>{side === "A" ? "Tek başına doğrulayabilir veya kıyasa temel alabilirsiniz." : "Aynı dosyaların aynı veya ileri kesimini seçin."}</p></div>
      <Badge tone={slot?.kind === "ready" ? "green" : "neutral"}>{slot?.kind === "ready" ? "Okundu" : loading ? "Okunuyor" : "ZIP"}</Badge></header>
    <div className="workshop-slot-body">
      <input type="file" accept=".zip,application/zip" ref={input} className="sr-only" tabIndex={-1} aria-label={`${side} için ZIP dosyası`} onChange={(e) => { select(e.currentTarget.files); e.currentTarget.value = ""; }} />
      <div className="workshop-drop" data-dragging={dragging} data-ready={slot?.kind === "ready"} aria-busy={loading} onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={(e) => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false); }} onDrop={drop}>
        <span className="section-icon">{slot?.kind === "ready" ? <FileArchive size={20} aria-hidden="true" /> : <UploadCloud size={22} aria-hidden="true" />}</span>
        <div><strong>{slot?.kind === "ready" || slot?.kind === "loading" ? slot.name : "Bir inceleme ZIP’i bırakın"}</strong>
          <p>{loading ? "Sağlama toplamları ve tablo ilişkileri denetleniyor…" : slot?.kind === "ready" ? "Arşiv yalnız bu sekmenin belleğinde." : "MERIDIAN İnceleme Paketi · en çok 16 MiB"}</p></div>
        <div className="workshop-buttons"><button ref={pick} type="button" className={`button ${slot?.kind === "ready" ? "button-neutral" : "button-primary"} button-compact`} onClick={() => input.current?.click()} disabled={loading}>{side} için ZIP seç <ArrowRight size={14} aria-hidden="true" /></button>
          {slot && <button type="button" className="button button-neutral button-compact" aria-label={`${side} paketini ${loading ? "durdur" : "kaldır"}`} onClick={() => { clear(); requestAnimationFrame(() => pick.current?.focus()); }}><Trash2 size={14} aria-hidden="true" /> {loading ? "İptal" : "Kaldır"}</button>}
        </div>
      </div>
      {slot?.kind === "error" && <LedgerErrorNote>{slot.message}</LedgerErrorNote>}
      {slot?.kind === "ready" && <ArchiveInfo slot={slot} access={access} recheck={recheck} />}
      {!slot && <p className="workshop-local-note"><LockKeyhole size={14} aria-hidden="true" /> Yükleme değil, yerel okuma.</p>}
    </div>
  </section>;
}
