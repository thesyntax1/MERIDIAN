"use client";

import { useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ChevronRight, CircleAlert, Download, FileSpreadsheet, Fingerprint, LockKeyhole, Package, ReceiptText, RotateCcw, UploadCloud } from "lucide-react";
import { channels, number, type Channel } from "@/lib/commerce";
import { csvLimit, csvSample } from "@/lib/csv";
import { importKinds, importTemplates, kindLabels, type ImportKind } from "@/lib/imports";
import type { ImportReceipt, WorkspaceSnapshot } from "@/lib/contracts";
import { PlatformRoadmap } from "./platform-roadmap";
import { Dialog, EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { downloadCsv, useWorkspace } from "./workspace";

const kindIcon = { sales: FileSpreadsheet, inventory: Package, payments: ReceiptText };
const kindTitles: Record<ImportKind, string> = { sales: "Sipariş ve maliyet", inventory: "Stok kesimi", payments: "Ödeme kayıtları" };
const kindHelp: Record<ImportKind, string> = {
  sales: "Her satır benzersiz bir sipariş kalemi olmalı. Mutabakat için payout_ref sütununa ilgili ödeme referansını yazın. Eski toplu satış şablonu da kâr hesabı için desteklenir.",
  inventory: "Tek bir kesim tarihi, SKU, eldeki adet, birim maliyet ve tedarik günü ekleyin. Satış geçmişi 28 günlük pencereyi kapsamıyorsa tükenme tahmini gösterilmez.",
  payments: "Kanal ve ödeme referansı satış dosyasındakiyle aynı olmalı. Henüz alınmamış tutar için received hücresini boş bırakın. Eşleşmeyen bir referans ödeme farkı sayılmaz.",
};
const dateTime = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });

function FileUploader({ onFile, label, note, onBusy }: { onFile: (csv: string, filename: string) => Promise<void> | void; label: string; note: string; onBusy?: (busy: boolean) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const locked = useRef(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function pick(file?: File) {
    if (!file || locked.current) return;
    setError("");
    if (!/\.csv$/i.test(file.name)) { setError("Lütfen .csv uzantılı bir dosya seçin."); return; }
    if (file.size > csvLimit) { setError("Dosya boyutu 580 KB sınırını aşıyor."); return; }
    locked.current = true;
    setLoading(true);
    onBusy?.(true);
    try {
      const raw = await file.arrayBuffer();
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true }).decode(raw); }
      catch { throw new Error("Dosyayı UTF-8 biçiminde kaydedip yeniden deneyin."); }
      await onFile(text, file.name);
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Dosya okunamadı."); }
    finally { locked.current = false; setLoading(false); onBusy?.(false); }
  }

  function drop(event: DragEvent) { event.preventDefault(); setDragging(false); void pick(event.dataTransfer.files[0]); }
  return <div className="importer-body">
    <input ref={inputRef} accept=".csv,text/csv" type="file" className="sr-only" tabIndex={-1} aria-label={label} onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ""; }} />
    <div className={`drop-zone ${dragging ? "drop-zone-active" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={drop} aria-busy={loading}>
      <span className="section-icon"><UploadCloud size={24} /></span><h3>CSV dosyanızı buraya bırakın</h3><p>UTF-8 CSV · En fazla 580 KB ve 4.000 kayıt</p><button type="button" className="button button-primary" disabled={loading} onClick={() => inputRef.current?.click()}>{loading ? "Doğrulanıyor…" : "Dosya seç"}</button>
    </div>
    {error && <div role="alert" className="upload-error"><CircleAlert size={18} />{error}</div>}
    <p className="upload-note">{note}</p>
  </div>;
}

function WorkspaceCallout() {
  const { snapshot } = useWorkspace();
  return <section className={`panel workspace-callout ${snapshot ? "workspace-callout-active" : ""}`}>
    <span className="section-icon"><LockKeyhole size={21} /></span><div><h2>{snapshot ? snapshot.workspace.name : "Özel çalışma alanı"}</h2><p>{snapshot ? "Satış, stok ve ödeme sürümleri bu çalışma alanında saklanır." : "Satış, stok ve ödeme dosyalarını birbirine bağlayın; her aktarımın kaydını saklayın."}</p></div>
    <Link prefetch={false} href="/calisma-alani" className={`button ${snapshot ? "button-neutral" : "button-primary"}`}>{snapshot ? "Hesabı yönet" : "Özel alanı aç"}<ArrowRight size={15} /></Link>
  </section>;
}

function LocalImports() {
  const { isDemo, source, importName, useCsv, resetData } = useWorkspace();
  return <div className="board-grid integrations-grid">
    <section className="panel importer">
      <SectionTitle title="Tarayıcıda satış CSV’si dene" caption="Dosyanız sunucuya gönderilmez."><button type="button" className="button button-neutral button-compact" onClick={() => downloadCsv("meridian-satis-sablonu.csv", csvSample)}><Download size={15} /> Örnek CSV</button></SectionTitle>
      <FileUploader onFile={useCsv} label="Satış CSV dosyası" note="Bu seçenek toplu satış şablonunu kullanır. Stok, sipariş ve ödeme eşleştirmesi için özel çalışma alanını açın. Tutarlar TRY cinsinden, noktalı ondalık biçimde olmalıdır." />
    </section>
    <section className="panel dataset-panel"><SectionTitle title="Etkin veri kaynağı" caption="Bu tarayıcıda kullanılan kayıtlar" />
      <div className="dataset-body"><div className="dataset-file"><span className="section-icon"><FileSpreadsheet size={21} /></span><span><strong>{isDemo ? "Atlas Commerce örnek verisi" : importName}</strong><small>{number(source.entries.length)} toplu satış kaydı · {number(source.products.length)} ürün</small></span></div>
        <span className="badge badge-green"><CheckCircle2 size={13} /> Etkin veri seti</span>
        <p>{isDemo ? "Kurgusal satış, stok ve ödeme kayıtları. Herhangi bir işletme hesabına bağlı değildir." : "Dosya yalnızca bu tarayıcıda saklanır. Örnek veriye dönerseniz içe aktarılan dosya kaldırılır."}</p>
        {isDemo ? <TextLink href="/genel-bakis">Örnek raporu aç</TextLink> : <button type="button" className="button button-neutral" onClick={resetData}><RotateCcw size={15} /> Örnek veriye dön</button>}
      </div>
    </section>
  </div>;
}

function PrivateImports({ snapshot }: { snapshot: WorkspaceSnapshot }) {
  const [kind, setKind] = useState<ImportKind>("sales");
  const [busy, setBusy] = useState(false);
  const { usePrivateCsv } = useWorkspace();
  const active = snapshot.history.filter((item) => item.active);
  return <>
    <div className="board-grid integrations-grid">
      <section className="panel importer" id="dosyalar">
        <SectionTitle title="Veri dosyası aktar" caption="Dosya, sunucuda doğrulanıp yeni bir sürüm olarak saklanır."><button type="button" className="button button-neutral button-compact" onClick={() => downloadCsv(`meridian-${kind}-sablonu.csv`, importTemplates[kind])}><Download size={15} /> Örnek CSV</button></SectionTitle>
        <div className="source-tabs"><div className="segmented" aria-label="Veri dosyası türü">{importKinds.map((option) => <button type="button" key={option} aria-pressed={option === kind} disabled={busy} onClick={() => setKind(option)}>{kindLabels[option]}</button>)}</div></div>
        <FileUploader key={kind} onBusy={setBusy} onFile={(csv, filename) => usePrivateCsv(kind, csv, filename)} label={`${kindLabels[kind]} CSV dosyası`} note={`${kindHelp[kind]} Her aktarım seçili veri türünün tamamını temsil eder.`} />
      </section>
      <section className="panel dataset-panel"><SectionTitle title="Etkin veri sürümleri" caption="Raporları besleyen son doğrulanmış dosyalar" />
        <div className="data-sources">{importKinds.map((key) => {
          const Icon = kindIcon[key], file = active.find((item) => item.kind === key);
          return <div className="data-source" key={key}><span className="section-icon"><Icon size={17} /></span><span><strong>{kindTitles[key]}</strong><small>{file ? `${file.name} · ${number(file.count)} kayıt` : "Henüz aktarılmadı"}</small></span>{file ? <CheckCircle2 size={15} className="source-done" /> : <span className="source-waiting" />}</div>;
        })}</div>
        {snapshot.dataset.settlements.length > 0 && snapshot.dataset.salesMode !== "orders" && <div className="card-note">Eşleştirme için ödeme referanslı sipariş CSV’si gerekir.</div>}
      </section>
    </div>
    <ImportHistory list={snapshot.history} />
  </>;
}

function ImportHistory({ list }: { list: ImportReceipt[] }) {
  const [open, setOpen] = useState<ImportReceipt | null>(null);
  return <section className="panel table-panel operations-table history-panel" id="aktarim-gecmisi">
    <SectionTitle title="Aktarım geçmişi" caption="Son 40 veri sürümü ve etkin dosyaların doğrulama makbuzları" /><div>
    {!list.length ? <EmptyState title="Henüz aktarım yok" text="Bir dosya doğrulandığında sürümü, satır sayısı ve özeti burada görünür." icon={Fingerprint} /> : <div className="table-scroll"><table>
      <thead><tr><th>Dosya / Tür</th><th>Tarih (TSİ)</th><th className="table-right">Kayıt</th><th>Metin özeti</th><th>Durum</th><th><span className="sr-only">Ayrıntı</span></th></tr></thead>
      <tbody>{list.map((item) => <tr key={item.id}><td><button type="button" className="product-link slim-identity" onClick={() => setOpen(item)}><strong>{item.name}</strong><small>{kindLabels[item.kind]}</small></button></td><td>{dateTime.format(new Date(item.createdAt))}</td><td className="table-right">{number(item.count)}</td><td><code>{item.sha256.slice(0, 12)}…</code></td><td><span className={`badge ${item.active ? "badge-green" : "badge-neutral"}`}>{item.active ? "Etkin" : "Önceki"}</span></td><td className="row-tail"><button type="button" className="icon-button row-arrow" aria-label={`${item.name} aktarım makbuzu`} onClick={() => setOpen(item)}><ChevronRight size={16} /></button></td></tr>)}</tbody>
    </table></div>}</div>
    {open && <Dialog title="Aktarım makbuzu" description={`${open.name} · ${kindLabels[open.kind]}`} icon={Fingerprint} onClose={() => setOpen(null)} variant="drawer">
      <dl className="detail-list"><div><dt>Doğrulanan kayıtlar</dt><dd>{number(open.count)}</dd></div><div><dt>Aktarım tarihi (TSİ)</dt><dd>{dateTime.format(new Date(open.createdAt))}</dd></div></dl>
      <div className="receipt-identifiers"><div><strong>Sürüm kimliği</strong><code>{open.id}</code></div><div><strong>Gönderilen UTF-8 metnin SHA-256 özeti</strong><code>{open.sha256}</code></div><div><strong>Normalleştirilmiş kayıtların SHA-256 özeti</strong><code>{open.canonicalSha256}</code></div></div>
      <div className="detail-note">Sıra veya satır sonu değişiklikleri aynı normalleştirilmiş kayıtları yeniden eklemez.</div>
    </Dialog>}
  </section>;
}

const templateChannelMark = {
  Trendyol: { symbol: "t", className: "channel-trendyol" },
  Hepsiburada: { symbol: "h", className: "channel-hb" },
  "Web mağazası": { symbol: "w", className: "channel-web" },
} satisfies Record<Channel, { symbol: string; className: string }>;

export function IntegrationsPage() {
  const { snapshot } = useWorkspace();
  return <div className="page-flow">
    <PageHeading eyebrow="VERİ KAYNAKLARI" title="Entegrasyonlar" subtitle="Çalışan dosya aktarımı ile planlanan platform bağlantılarını ayrı görün."><a className="text-link" href="#platform-hedefleri">Platform hedefleri <ArrowRight size={15} aria-hidden="true" /></a><TextLink href="/finans-defteri">Finans defterine git</TextLink></PageHeading>
    <WorkspaceCallout />
    {snapshot ? <PrivateImports snapshot={snapshot} /> : <LocalImports />}
    <section className="panel connector-panel">
      <SectionTitle title="Bugün: Meridian CSV şablonu" caption="TRY dosyasında kabul edilen kanal etiketleri. Platformdan indirilen ham dosya veya canlı mağaza bağlantısı değildir." />
      <div className="connector-list">{channels.map((label) => {
        const { symbol, className } = templateChannelMark[label];
        return <div className="connector-item" key={label}><span className={`channel-mark ${className}`} aria-hidden="true">{symbol}</span><div><strong>{label}</strong><small>Standart şablonla aktarım</small></div><span className="badge badge-neutral">CSV</span></div>;
      })}</div>
    </section>
    <PlatformRoadmap />
  </div>;
}
