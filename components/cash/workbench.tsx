"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CalendarClock, Download, FileUp, Fingerprint, LockKeyhole, RefreshCw, Save, ShieldCheck, Wallet } from "lucide-react";
import { cashCsv, type CashExport } from "@/lib/cash/export";
import { DeskBanner } from "../desk-banner";
import { forkSchedule, readCashSettings, scheduleHeader, scheduleName } from "@/lib/cash/input";
import { cashDelays, cashHorizons, cashRates, maxScheduleBytes, type CashFocus, type CashPreview, type CashSettings, type CashView, type PurchaseInput, type SavedCalendar, type ScheduleFile } from "@/lib/cash/model";
import { freshCalendar } from "@/lib/cash/calendar";
import { cashSampleDue, cashSampleFile, cashSampleSettings, sampleCalendar } from "@/lib/cash/sample";
import { dateLabel } from "@/lib/commerce";
import { parseCents } from "@/lib/csv";
import { tryText } from "@/lib/ledger/export";
import { isLedgerDate } from "@/lib/ledger/model";
import { amount, LedgerErrorNote } from "../ledger/common";
import { Dialog, EmptyState, PageHeading, SectionTitle, TextLink } from "../ui";
import { downloadBlob, downloadCsv, useWorkspace } from "../workspace";
import { scopedClient, WorkspaceRequestError, type WorkspaceClient } from "../workspace-client";
import { CalendarReport } from "./report";

type Fields = Omit<CashSettings, "opening" | "floor"> & { opening: string; floor: string };
type Draft = { version: number; settings: CashSettings; file: ScheduleFile | null; purchase: PurchaseInput | null };
const time = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const template = scheduleHeader.join(",") + "\n";
const fieldsOf = (settings: CashSettings): Fields => ({ ...settings, opening: tryText(settings.opening), floor: tryText(settings.floor) });
function moneyInput(value: string, signed = false) {
  const text = value.trim().replace(",", ".");
  return signed && text.startsWith("-") ? -parseCents(text.slice(1)) : parseCents(text);
}
function toSettings(fields: Fields) {
  let opening: number, floor: number;
  try { opening = moneyInput(fields.opening, true); floor = moneyInput(fields.floor); }
  catch { throw new Error("Bakiye ve tamponu, binlik ayırıcı olmadan en çok iki ondalıkla girin."); }
  return readCashSettings({ ...fields, opening, floor });
}
function CashFields({ value, change, disabled = false, fixedDate = false }: { value: Fields; change: (next: Fields) => void; disabled?: boolean; fixedDate?: boolean }) {
  return <div className="cash-fields">
    <label className="field-label"><span>Kesim günü</span><input aria-label="Kesim günü" required type="date" min="2000-01-01" max="2099-12-17" value={value.asOf} disabled={disabled || fixedDate} onChange={(e) => change({ ...value, asOf: e.target.value })} /></label>
    <label className="field-label"><span>Banka kapanışı (TRY)</span><input aria-label="Banka kapanışı (TRY)" required maxLength={13} inputMode="text" value={value.opening} placeholder="Örn. 11000" disabled={disabled} onChange={(e) => change({ ...value, opening: e.target.value })} /></label>
    <label className="field-label"><span>Kasa tamponu (TRY)</span><input aria-label="Kasa tamponu (TRY)" required maxLength={12} inputMode="decimal" value={value.floor} disabled={disabled} onChange={(e) => change({ ...value, floor: e.target.value })} /></label>
    <label className="field-label"><span>Projeksiyon ufku</span><select className="ledger-select" aria-label="Projeksiyon ufku" value={value.horizon} disabled={disabled} onChange={(e) => change({ ...value, horizon: Number(e.target.value) as Fields["horizon"] })}>{cashHorizons.map((n) => <option key={n} value={n}>{n} gün</option>)}</select></label>
    <label className="field-label"><span>Stres gecikmesi</span><select className="ledger-select" aria-label="Stres gecikmesi" value={value.delay} disabled={disabled} onChange={(e) => change({ ...value, delay: Number(e.target.value) as Fields["delay"] })}>{cashDelays.map((n) => <option key={n} value={n}>{n} gün</option>)}</select></label>
    <label className="field-label"><span>Streste tahsilat oranı</span><select className="ledger-select" aria-label="Streste tahsilat oranı" value={value.rate} disabled={disabled} onChange={(e) => change({ ...value, rate: Number(e.target.value) as Fields["rate"] })}>{cashRates.map((n) => <option key={n} value={n}>%{n}</option>)}</select></label>
  </div>;
}

function CashExample({ focus, evidenceFirst }: { focus?: string; evidenceFirst: boolean }) {
  const [fields, setFields] = useState(fieldsOf(cashSampleSettings));
  const [basket, setBasket] = useState(true), [caseData, setCaseData] = useState({ settings: cashSampleSettings, basket: true });
  const [error, setError] = useState("");
  const report = useMemo(() => sampleCalendar(caseData.settings, caseData.basket), [caseData]);
  function calculate(e: FormEvent) {
    e.preventDefault(); setError("");
    try { setCaseData({ settings: toSettings(fields), basket }); }
    catch (e) { setError(e instanceof Error ? e.message : "Örnek hesaplanamadı."); }
  }
  return <>
    <DeskBanner tone="cash" label="30 GÜNLÜK NAKİT PLANI" icon={CalendarClock} title="Sepet bütçeye sığabilir. Peki vadesinde ödenebilir mi?"
      text="₺8.100’lük örnek sepeti, açık borçları ve teyit bekleyen tahsilatları aynı gün sonu takviminde karşılaştır. Bu senaryo özel kayıtlarına aktarılmaz." />
    <section className="panel studio-form cash-form"><SectionTitle title="Örnek senaryonun ayarları" caption="Normal ve stres bakiyesi aynı kapanıştan başlar." /><form onSubmit={calculate}>
      <CashFields value={fields} change={setFields} fixedDate />
      <div className="cash-form-foot"><label className="studio-check"><input type="checkbox" checked={basket} onChange={(e) => setBasket(e.target.checked)} /> Örnek alım sepetini ekle</label><button type="submit" className="button button-primary"><RefreshCw size={15} /> Senaryoyu hesapla</button></div>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    </form></section>
    <CalendarReport report={report} focus={focus} evidenceFirst={evidenceFirst} title="Örnek nakit eğrisi" tools={<button className="button button-neutral button-compact" type="button" onClick={() => downloadBlob("meridian-nakit-ornek.csv", new Blob([cashCsv(report, "daily")], { type: "text/csv;charset=utf-8" }))}><Download size={15} /> Örnek günler CSV</button>} />
  </>;
}

function CashEditor({ view, preferred, seed, client, onSave, onReload }: { view: CashView; seed: SavedCalendar | null; preferred: string | null; client: WorkspaceClient; onSave: (saved: SavedCalendar, duplicate: boolean) => void; onReload: () => void }) {
  const [fields, setFields] = useState<Fields>(() => seed ? fieldsOf(seed.report.settings) : { asOf: "", opening: "", floor: "0", horizon: 30, delay: 7, rate: 75 });
  const [file, setFile] = useState<ScheduleFile | null>(() => seed ? forkSchedule(seed.report) : null), [edit, setEdit] = useState(false);
  const [purchase, setPurchase] = useState(seed ? seed.report.purchase?.id ?? "" : preferred ?? ""), [due, setDue] = useState(seed?.report.purchase?.due ?? "");
  const [draft, setDraft] = useState<{ input: Draft; preview: CashPreview } | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null), task = useRef<AbortController | null>(null);
  const missingPurchase = !!purchase && !view.choices.some(({ id }) => id === purchase);
  useEffect(() => () => task.current?.abort(), []);
  useEffect(() => { setDraft(null); }, [view.ledgerVersion, view.inventory]);
  const dirty = () => { setDraft(null); setError(""); };
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (task.current) return;
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    try { await work(controller.signal); }
    catch (e) { if (!controller.signal.aborted) {
      setError(e instanceof Error ? e.message : "Nakit takvimi hazırlanamadı.");
      if (e instanceof WorkspaceRequestError && e.status === 409) setDraft(null);
    } }
    finally { if (task.current === controller) task.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  function pick(chosen?: File) {
    if (!chosen) return;
    dirty(); setFile(null);
    void run(async (signal) => {
      if (!/\.csv$/i.test(chosen.name) || chosen.size > maxScheduleBytes) throw new Error("En fazla 320 KB boyutunda .csv seçin.");
      let csv: string;
      try { csv = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await chosen.arrayBuffer()); }
      catch { throw new Error("Takvim CSV’si geçerli UTF-8 değil."); }
      if (!signal.aborted) setFile({ name: chosen.name, csv });
    });
  }
  function preview(e: FormEvent) {
    e.preventDefault(); setDraft(null);
    void run(async (signal) => {
      if (missingPurchase) throw new Error("Seçilen sepet etkin stok kesiminde bulunmuyor. Sepeti kaldırın veya yeni plan seçin.");
      const input = { version: view.ledgerVersion, settings: toSettings(fields), file, purchase: purchase ? { plan: purchase, due } : null };
      const result: CashPreview = await (await client("cash-calendar", { signal, body: { action: "preview", ...input } })).json();
      if (!signal.aborted) setDraft({ input, preview: result });
    });
  }
  function save() {
    if (!draft) return;
    void run(async (signal) => {
      const result: { calendar: SavedCalendar; duplicate: boolean } = await (await client("cash-calendar", { signal, body: { action: "save", ...draft.input, digest: draft.preview.digest } })).json();
      if (!signal.aborted) { setDraft(null); onSave(result.calendar, result.duplicate); }
    });
  }
  const workspace = useWorkspace().snapshot?.workspace.id;
  return <>
    <section className="panel studio-form cash-form" id="nakit-taslagi" tabIndex={-1} aria-label="Yeni nakit senaryosu formu" aria-busy={busy}>
      <SectionTitle title="Yeni nakit senaryosu" caption={`${view.ledgerVersion ? `Finans defteri v${view.ledgerVersion}` : "Defter boş · yalnız dış giriş ve ödemeler hesaplanabilir"} · sadece kesimde açık vadeler`}>
        <button type="button" className="button button-neutral button-compact" onClick={onReload} disabled={busy}><RefreshCw size={15} /> Kaynakları yenile</button>
      </SectionTitle>
      <form onSubmit={preview}>
        {seed && <p className="cash-draft-note">Kayıtlı senaryodan yeni taslak. Önceki kayıt değişmez; hesap güncel kaynakları kullanacak.</p>}
        <CashFields value={fields} change={(next) => { dirty(); setFields(next); }} disabled={busy} />
        <div className="cash-input-grid">
          <div className="cash-input-box">
            <h3>1. Açık vade çizelgesi</h3><p>Kesimden önce kapanan ödemeleri eklemeyin. Boşsa yalnız açılış ve varsa sepet projekte edilir.</p>
            <input ref={picker} type="file" accept=".csv,text/csv" tabIndex={-1} className="sr-only" aria-label="Vade çizelgesi CSV" disabled={busy} onChange={(e) => { const selected = e.target.files?.[0]; e.target.value = ""; pick(selected); }} />
            <div className="cash-buttons"><button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => picker.current?.click()}><FileUp size={15} /> Takvim CSV seç</button>
              <button type="button" className="text-link" onClick={() => downloadCsv(scheduleName, cashSampleFile.csv)} disabled={busy}><Download size={14} /> Örnek CSV</button></div>
            {file && <div className="studio-selected-file"><span>{file.name}</span><button type="button" className="text-link" disabled={busy} onClick={() => { dirty(); setFile(null); setEdit(false); }}>Takvimi kaldır</button></div>}
            <button type="button" className="text-link" aria-expanded={edit} disabled={busy} onClick={() => setEdit((old) => !old)}>{edit ? "Metin düzenleyiciyi kapat" : "Takvimi metin olarak düzenle"}</button>
            {edit && <label className="field-label"><span>Takvim CSV metni</span><textarea aria-label="Takvim CSV metni" rows={6} spellCheck={false} disabled={busy} maxLength={maxScheduleBytes} value={file?.csv ?? template} onChange={(e) => { dirty(); setFile({ name: file?.name ?? scheduleName, csv: e.target.value }); }} /></label>}
          </div>
          <div className="cash-input-box">
            <h3>2. Varsayımsal alım ödemesi</h3><p>İsteğe bağlı. Hesap, etkin stok kesiminden sepete ayrılan tutarı kendisi alır; ödeme tarihini sen girersin.</p>
            <label className="field-label"><span>Alım sepeti</span><select aria-label="Alım sepeti" className="ledger-select" disabled={busy} value={purchase} onChange={(e) => { dirty(); setPurchase(e.target.value); }}><option value="">Sepeti dahil etme</option>
              {missingPurchase && <option value={purchase}>Önceki kesim · yeniden seçin</option>}
              {view.choices.map((option) => <option key={option.id} value={option.id}>{dateLabel(option.date)} · {amount(option.cost)} · {time.format(new Date(option.createdAt))}</option>)}</select></label>
            {purchase && <label className="field-label"><span>Sepet ödeme günü</span><input aria-label="Sepet ödeme günü" type="date" required value={due} onChange={(e) => { dirty(); setDue(e.target.value); }} disabled={busy} /></label>}
            {!view.choices.length && <TextLink href="/stok-planlayici">Kaydedilebilir alım planı hazırla</TextLink>}
          </div>
        </div>
        <div className="cash-form-foot"><button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => {
          dirty(); setFields(fieldsOf(cashSampleSettings)); setFile(cashSampleFile); if (purchase) setDue(cashSampleDue);
        }}>Örnek takvim ve ayarları seç</button><button type="submit" className="button button-primary" disabled={busy}><Wallet size={16} /> {busy ? "İşleniyor…" : "Nakit planını hesapla"}</button></div>
        {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      </form>
    </section>
    {draft && <CalendarReport report={draft.preview.report} key={draft.preview.digest} workspace={workspace} title="Nakit planı ön izlemesi" tools={<button type="button" className="button button-primary" disabled={busy} onClick={save}><Save size={16} /> Senaryoyu kaydet</button>} />}
  </>;
}

function SavedView({ calendar, view, client, workspace, onFocus, onReload, onFork, focus, evidenceFirst }: { calendar: SavedCalendar; view: CashView; client: WorkspaceClient; workspace: string; onFocus: (focus: CashFocus) => void; onReload: () => void; onFork: () => void; focus?: string; evidenceFirst: boolean }) {
  const [receiptOpen, setReceiptOpen] = useState(false), [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const { receipt, report } = calendar;
  const followed = view.focus.id === receipt.id;
  const eligible = freshCalendar(report, view.ledgerVersion, view.inventory);
  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (running.current) return;
    const controller = new AbortController(); running.current = controller; setBusy(true); setError("");
    try { await action(controller.signal); }
    catch (e) { if (!controller.signal.aborted) {
      setError(e instanceof Error ? e.message : "İşlem tamamlanamadı.");
      if (e instanceof WorkspaceRequestError && e.status === 409) onReload();
    } }
    finally { if (running.current === controller) running.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  function exportReport(kind: CashExport) {
    void run(async (signal) => {
      const blob = await (await client(`cash-calendar/export?${new URLSearchParams({ scenario: receipt.id, report: kind })}`, { signal })).blob();
      if (!signal.aborted) downloadBlob(`meridian-nakit-${kind}-${receipt.asOf}.csv`, blob);
    });
  }
  return <>
    <section className="panel workspace-callout cash-saved"><span className="section-icon"><Fingerprint size={21} /></span><div><h2>Kayıtlı nakit senaryosu</h2><p>{time.format(new Date(receipt.createdAt))} · {receipt.version ? `Defter v${receipt.version}` : "Defter kaydı yok"} · {eligible ? followed ? "Operasyon takibinde" : "Yalnız arşiv kaydı; takibe alınabilir" : "Dayanak değişti veya kesimden sonra banka kaydı var. Arşiv görünümü."}</p></div>
      <div className="cash-buttons"><button type="button" className="button button-neutral button-compact" onClick={onFork}>Yeni taslak çıkar</button><button type="button" className="button button-neutral button-compact" onClick={() => setReceiptOpen(true)}>Senaryo makbuzu</button>
        {(eligible || followed) && <button type="button" className={`button ${followed ? "button-neutral" : "button-primary"} button-compact`} disabled={busy} onClick={() => void run(async (signal) => {
          const next: CashFocus = await (await client("cash-calendar", { signal, body: { action: "focus", scenario: followed ? null : receipt.id, revision: view.focus.revision } })).json();
          if (!signal.aborted) onFocus(next);
        })}><ShieldCheck size={15} /> {followed ? "Takibi kaldır" : "Operasyon takibine al"}</button>}</div>
    </section>
    <p className="cash-follow-note">Kaydetmek tek başına kuyruğu değiştirmez. Bir takvimi takibe almak, varsa önceki takibi değiştirir; eski kayıt ve karar geçmişi kalır.</p>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    <CalendarReport report={report} workspace={workspace} focus={focus} evidenceFirst={evidenceFirst} title="Kayıtlı nakit eğrisi" tools={<div className="cash-buttons"><button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => exportReport("daily")}><Download size={15} /> Günler CSV</button><button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => exportReport("evidence")}><Download size={15} /> Dayanak CSV</button></div>} />
    {receiptOpen && <Dialog title="Nakit senaryosu makbuzu" description={report.rules} variant="drawer" icon={Fingerprint} onClose={() => setReceiptOpen(false)}><div className="receipt-identifiers">
      <div><strong>Takvim kimliği</strong><code>{receipt.id}</code></div><div><strong>Ön izleme özeti</strong><code>{receipt.digest}</code></div>
      <div><strong>Finans kaynağı</strong><code>{receipt.version ? `v${receipt.version} · ${receipt.asOf}` : "Kayıt yok"}</code></div>
      {report.file && <div><strong>{report.file.name} · {report.file.count} kayıt</strong><code>{report.file.sha256}</code></div>}
      {report.purchase && <div><strong>Kaynak stok planı</strong><code>{report.purchase.id}</code></div>}
    </div></Dialog>}
  </>;
}

function CashPrivate({ client, workspace, scenario, purchase, focus, evidenceFirst }: { client: WorkspaceClient; workspace: string; scenario: string | null; purchase: string | null; focus?: string; evidenceFirst: boolean }) {
  const [target, setTarget] = useState(scenario), [refresh, setRefresh] = useState(0);
  const [seed, setSeed] = useState<{ calendar: SavedCalendar; revision: number } | null>(null);
  useEffect(() => { if (seed) document.getElementById("nakit-taslagi")?.focus(); }, [seed]);
  const [view, setView] = useState<CashView | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true);
  const { setToast } = useWorkspace();
  const reload = () => setRefresh((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController(); setError(""); setLoading(true);
    const params = new URLSearchParams(); if (target) params.set("scenario", target); if (purchase) params.set("purchase", purchase);
    client(`cash-calendar?${params}`, { signal: controller.signal }).then((response) => response.json()).then((data: CashView) => {
      if (!controller.signal.aborted) setView(data);
    }).catch((e) => { if (!controller.signal.aborted) { setError(e.message); setView(null); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [client, target, purchase, refresh]);
  if (!view) return error ? <div><LedgerErrorNote>{error}</LedgerErrorNote><TextLink href="/nakit-takvimi">Nakit takvimine dön</TextLink></div> : <div className="panel ledger-loading" role="status">Takvim kaynakları yükleniyor…</div>;
  const selected = !target || view.selected?.receipt.id === target ? view.selected : null;
  return <>
    {loading && <p className="sr-only" role="status">Takvim kaynakları yenileniyor…</p>}
    {selected && <SavedView key={selected.receipt.id} calendar={selected} view={view} workspace={workspace} client={client} focus={scenario === selected.receipt.id ? focus : undefined} evidenceFirst={scenario === selected.receipt.id && evidenceFirst} onReload={reload} onFork={() => setSeed((old) => ({ calendar: selected, revision: (old?.revision ?? 0) + 1 }))} onFocus={(next) => {
      setTarget(selected.receipt.id); setView((old) => old ? { ...old, focus: next } : old); reload(); setToast(next.id ? "Operasyon takibine alındı." : "Nakit takibi kaldırıldı.");
    }} />}
    <CashEditor key={seed?.revision ?? 0} seed={seed?.calendar ?? null} view={view} preferred={purchase} client={client} onReload={reload} onSave={(saved, duplicate) => {
      setTarget(saved.receipt.id); setView((old) => old ? { ...old, selected: saved } : old); reload(); setToast(duplicate ? "Bu senaryo zaten kayıtlı. Yeni kayıt oluşturulmadı." : "Nakit senaryosu kaydedildi; operasyon takibi değişmedi.");
    }} />
    {view.history.length > 0 && <section className="panel studio-history"><SectionTitle title="Saklanan nakit senaryoları" caption="Son 20 sürüm; hesap ve dayanaklar kaydedildiği haliyle açılır." /><ul className="studio-simple-list">{view.history.map((entry) => <li key={entry.id}>
      <span><strong>{dateLabel(entry.asOf, true)} → {dateLabel(entry.through, true)}</strong><small>{time.format(new Date(entry.createdAt))} · Stres tabanı {amount(entry.stressMin)}{view.focus.id === entry.id && " · Takip seçimi"}</small></span><button type="button" className="text-link" aria-label={`${entry.asOf} · ${amount(entry.stressMin)} nakit senaryosunu aç`} onClick={() => setTarget(entry.id)}>Senaryoyu aç <ArrowRight size={14} /></button>
    </li>)}</ul></section>}
  </>;
}

export function CashWorkbench() {
  const query = useSearchParams(), { snapshot, signupAllowed, invalidateWorkspace } = useWorkspace();
  const workspace = snapshot?.workspace.id, bound = query.get("workspace"), scenario = query.get("scenario"), purchase = query.get("purchase");
  const date = query.get("date"), focus = date && isLedgerDate(date) ? date : undefined;
  const evidenceFirst = query.get("tab") === "evidence";
  const client = useMemo(() => workspace ? scopedClient(workspace, invalidateWorkspace) : null, [workspace, invalidateWorkspace]);
  const unavailable = (!!bound && bound !== workspace) || (!!(scenario || purchase) && !workspace);
  return <div className="page-flow studio-page cash-page"><PageHeading eyebrow="NAKİT VE VADE RİSKİ" title="Nakit takvimi" subtitle="Gün sonu kasasını, beklenen tahsilatları ve alım sepetinin ödeme etkisini birlikte test et.">
    <TextLink href="/operasyon-merkezi">Operasyon merkezi</TextLink>{workspace && !bound && !scenario && !purchase && query.get("demo") !== "1" && <TextLink href="/nakit-takvimi?demo=1">Örnek nakit planı</TextLink>}
  </PageHeading>
    {!snapshot && signupAllowed === null ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div>
      : unavailable ? <section className="panel"><EmptyState icon={LockKeyhole} title="Bu nakit dayanağı özel çalışma alanına bağlı" text="Kaynağın oluşturulduğu çalışma alanında oturum aç. Örnek nakit takvimi bu kaydın yerine gösterilmez." link={{ href: "/calisma-alani", label: "Hesap ve oturum" }} /></section>
      : client && workspace && (bound || scenario || purchase || query.get("demo") !== "1") ? <CashPrivate key={`${workspace}:${query.toString()}`} workspace={workspace} client={client} scenario={scenario} purchase={purchase} focus={focus} evidenceFirst={evidenceFirst} />
      : <CashExample key={query.toString()} focus={focus} evidenceFirst={evidenceFirst} />}
  </div>;
}
