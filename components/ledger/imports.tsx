"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, CircleCheck, Download, FileCheck2, FilePlus2, Fingerprint, Trash2 } from "lucide-react";
import { number } from "@/lib/commerce";
import { csvLimit } from "@/lib/csv";
import type { LedgerImportResult, LedgerPreview, LedgerView } from "@/lib/ledger/contracts";
import { ledgerLabels, ledgerNames } from "@/lib/ledger/input";
import { ledgerKinds, maxPackageBytes, type ImportReceipt, type LedgerFile, type LedgerKind } from "@/lib/ledger/model";
import { sampleFiles } from "@/lib/ledger/sample";
import { Dialog, EmptyState, SectionTitle } from "../ui";
import { downloadCsv } from "../workspace";
import { LedgerRequestError, type LedgerClient } from "./client";
import { amount, BatchBadge, LedgerErrorNote } from "./common";

const timestamp = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const help: Record<LedgerKind, string> = {
  sale: "Sipariş ve ürün; satıcı indiriminden önceki tutar.", refund: "Kısmi iade, fiyat iadesi veya eski iadenin iptali.",
  charge: "Ürün maliyeti, komisyon, vergi, rezerv ve diğer kesintiler.", allocation: "Kaynak olayın hangi hakedişe ne kadar ayrıldığı.",
  statement: "Pazaryerinin bağımsız olarak kaydettiği satırlar.", transfer: "Bağımsız banka kayıtları; aynı hakedişe birden fazla hareket olabilir.",
};

export function LedgerImporter({ client, empty, onSaved }: { client: LedgerClient; empty: boolean; onSaved: (result: LedgerImportResult) => void }) {
  const [files, setFiles] = useState<Partial<Record<LedgerKind, LedgerFile>>>({});
  const [preview, setPreview] = useState<LedgerPreview | null>(null);
  const [phase, setPhase] = useState<"read" | "preview" | "save" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const picked = ledgerKinds.flatMap((kind) => files[kind] ? [files[kind]] : []);

  function clearPreview() { setPreview(null); setError(""); setMessage(""); }
  async function select(kind: LedgerKind, file?: File) {
    if (!file || phase) return;
    clearPreview();
    setFiles((previous) => ({ ...previous, [kind]: undefined }));
    const controller = new AbortController(); active.current = controller;
    setPhase("read");
    try {
      if (!/\.csv$/i.test(file.name) || file.size > csvLimit) throw new Error("580 KB sınırını aşmayan bir .csv seçin.");
      let csv: string;
      try { csv = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); }
      catch { throw new Error("Dosya UTF-8 CSV olarak okunamadı."); }
      if (!controller.signal.aborted) setFiles((previous) => ({ ...previous, [kind]: { kind, name: file.name, csv } }));
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Dosya okunamadı."); }
    finally { if (!controller.signal.aborted) setPhase(null); }
  }

  async function validate() {
    if (phase || !picked.length || !client.preview) return;
    clearPreview();
    if (picked.reduce((sum, file) => sum + new TextEncoder().encode(file.csv).byteLength, 0) > maxPackageBytes) { setError("Paket toplamı 1,4 MB sınırını aşıyor."); return; }
    const controller = new AbortController(); active.current = controller;
    setPhase("preview");
    try {
      const result = await client.preview(picked, controller.signal);
      if (!controller.signal.aborted) setPreview(result);
    } catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Paket doğrulanamadı."); }
    finally { if (!controller.signal.aborted) setPhase(null); }
  }

  async function save() {
    if (phase || !preview?.added || !client.save) return;
    const controller = new AbortController(); active.current = controller;
    setPhase("save"); setError("");
    try {
      const result = await client.save(picked, preview, controller.signal);
      if (controller.signal.aborted) return;
      setFiles({}); setPreview(null);
      setMessage(result.receipt ? `Defter v${result.version} kaydedildi: ${number(result.receipt.count)} yeni kayıt.` : "Bu kayıtlar zaten defterde. Yeni sürüm oluşturulmadı.");
      onSaved(result);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof LedgerRequestError && failure.status === 409) setPreview(null);
      setError(failure instanceof Error ? failure.message : "Paket kaydedilemedi.");
    } finally { if (!controller.signal.aborted) setPhase(null); }
  }

  return <section className="panel ledger-import" aria-busy={phase !== null}>
    <SectionTitle title="Finans defterine kayıt ekle" caption="1. Dosyaları seçin · 2. Paketi doğrulayın · 3. Yeni sürümü onaylayın">
      {empty && <button type="button" className="button button-neutral" disabled={!!phase} onClick={() => { clearPreview(); setFiles(Object.fromEntries(sampleFiles.map((file) => [file.kind, file]))); }}><FilePlus2 size={16} /> Örnek dosyaları seç</button>}
    </SectionTitle>
    <p className="ledger-table-note">Bu alan eski satış/ödeme şablonlarından ayrıdır. Hareketler bir kez eklenir ve üzerine yazılmaz. Dosya başına 580 KB / 4.000 kayıt, paket başına 1,4 MB / 8.000 kayıt. Arena önizlemesinde yalnızca test verisi kullanın.</p>
    <div className="ledger-file-grid">
      {ledgerKinds.map((kind) => <div className="ledger-file" key={kind}>
        <div><strong>{ledgerLabels[kind]}</strong><p>{help[kind]}</p></div>
        <label className="ledger-file-picker"><span className="sr-only">{ledgerLabels[kind]} CSV</span><input type="file" accept=".csv,text/csv" disabled={!!phase} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void select(kind, file); }} /></label>
        <div className="ledger-file-tools"><button type="button" className="text-link" onClick={() => downloadCsv(ledgerNames[kind], sampleFiles.find((file) => file.kind === kind)!.csv)}><Download size={14} /> Örnek CSV</button>{files[kind] && <button type="button" className="icon-button" aria-label={`${ledgerLabels[kind]} dosyasını kaldır`} disabled={!!phase} onClick={() => { clearPreview(); setFiles((previous) => ({ ...previous, [kind]: undefined })); }}><Trash2 size={14} /></button>}</div>
        {files[kind] && <span className="ledger-file-selected" title={files[kind].name}><CircleCheck size={14} />{files[kind].name}</span>}
      </div>)}
    </div>
    <div className="ledger-import-actions"><span>{picked.length} / 6 dosya seçili</span><button type="button" className="button button-primary" disabled={!!phase || !picked.length} onClick={validate}><FileCheck2 size={16} />{phase === "preview" ? "Doğrulanıyor…" : "Paketi doğrula"}</button></div>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}{message && <p className="ledger-import-message" role="status"><CircleCheck size={16} /> {message}</p>}
    {preview && <div className="ledger-import-preview" aria-label="Paket ön izlemesi">
      <h3>Paket ön izlemesi</h3><p>Defter v{preview.baseVersion} → {preview.added ? `v${preview.baseVersion + 1}` : "değişiklik yok"} · {number(preview.added)} yeni · {number(preview.duplicates)} tekrar · Toplam {number(preview.afterEvents)} olay</p>
      <p>{ledgerKinds.filter((kind) => preview.byKind[kind]).map((kind) => `${ledgerLabels[kind]}: ${number(preview.byKind[kind])}`).join(" · ") || "Tüm kayıtlar daha önce eklendi."}</p>
      {!!preview.affected.length && <ul className="ledger-preview-list">{preview.affected.map((batch) => <li key={`${batch.channel}:${batch.id}`}><strong>{batch.id}</strong><span>{amount(batch.expected)} / {amount(batch.posted)} / {amount(batch.bank)}</span><BatchBadge status={batch.status} /></li>)}</ul>}
      {preview.affectedCount > preview.affected.length && <p>+ {number(preview.affectedCount - preview.affected.length)} hakediş daha etkilenir.</p>}
      <p>Kaydedilmeden defter değişmez. Arada başka bir aktarım yapılırsa paketi yeniden doğrulayın.</p>
      {!!preview.added && <button type="button" className="button button-primary" disabled={!!phase} onClick={save}>{phase === "save" ? "Kaydediliyor…" : "Deftere kaydet"} <ArrowRight size={15} /></button>}
    </div>}
  </section>;
}

export function LedgerReceipts({ view, onVersion }: { view: LedgerView; onVersion: (version: number) => void }) {
  const [shown, setShown] = useState<ImportReceipt | null>(null);
  const list = view.selectedReceipt && !view.history.some((receipt) => receipt.version === view.selectedReceipt!.version) ? [...view.history, view.selectedReceipt] : view.history;
  return <section className="panel table-panel ledger-table ledger-history">
    <SectionTitle title="Defter aktarım geçmişi" caption="Son 20 aktarım ve seçili sürüm. Makbuz, özgün dosya ve satır kimliklerini doğrular." />
    {!list.length ? <EmptyState title="Henüz defter sürümü yok" text="İlk onaylanan paketin kaynağı ve SHA-256 özeti burada görünür." icon={Fingerprint} /> : <div className="table-scroll"><table>
      <thead><tr><th>Sürüm / Tarih (TSİ)</th><th className="table-right">Yeni kayıt</th><th className="table-right">Tekrar</th><th>Dosya</th><th>Görünüm</th></tr></thead>
      <tbody>{list.map((receipt) => <tr key={receipt.version}>
        <td><button type="button" className="product-link slim-identity" onClick={() => setShown(receipt)}><strong>Defter v{receipt.version}</strong><small>{timestamp.format(new Date(receipt.createdAt))}</small></button></td>
        <td className="table-right">{number(receipt.count)}</td><td className="table-right">{number(receipt.duplicates)}</td><td>{receipt.files.length}</td>
        <td>{receipt.version === view.scope.version ? <span className="badge badge-green">Seçili</span> : <button className="text-link" type="button" onClick={() => onVersion(receipt.version)}>Raporu göster <ArrowRight size={14} /></button>}</td>
      </tr>)}</tbody>
    </table></div>}
    {shown && <Dialog title={`Defter v${shown.version} aktarım makbuzu`} description={timestamp.format(new Date(shown.createdAt))} icon={Fingerprint} onClose={() => setShown(null)} variant="drawer">
      <dl className="detail-list"><div><dt>Yeni kayıt</dt><dd>{number(shown.count)}</dd></div><div><dt>Tekrar</dt><dd>{number(shown.duplicates)}</dd></div></dl>
      <div className="receipt-identifiers"><div><strong>Paket manifesti · SHA-256</strong><code>{shown.digest}</code></div>{shown.files.map((file) => <div key={file.kind}><strong>{file.name} · {number(file.count)} kayıt</strong><code>{file.sha256}</code></div>)}</div>
      <div className="detail-note">Dosya özetleri gönderilen UTF-8 metne aittir. Özgün dosyaları çalışma alanınız dışında arşivleyin.</div>
    </Dialog>}
  </section>;
}
