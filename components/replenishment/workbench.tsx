"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarClock, Download, FileCheck2, FileUp, Fingerprint, Layers3, LockKeyhole, RefreshCw, Save, Truck } from "lucide-react";
import { dateLabel } from "@/lib/commerce";
import { DeskBanner } from "../desk-banner";
import { purchaseRef } from "@/lib/purchases/model";
import { parseCents } from "@/lib/csv";
import { tryText } from "@/lib/ledger/export";
import { planCsv } from "@/lib/replenishment/export";
import { parsePlanFiles, planFileLimit, planLabels } from "@/lib/replenishment/input";
import { historyDays, percentileChoices, planKinds, reviewChoices, type FileBasis, type PlanFile, type PlanKind, type PlanPreview, type PlanningView, type PlanSource, type SavedPlan, type Settings } from "@/lib/replenishment/model";
import { buildStockPlan } from "@/lib/replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockCsv, sampleStockDate } from "@/lib/replenishment/sample";
import { amount, LedgerErrorNote } from "../ledger/common";
import { Dialog, EmptyState, PageHeading, SectionTitle, TextLink } from "../ui";
import { downloadBlob, downloadCsv, useWorkspace } from "../workspace";
import { scopedClient, WorkspaceRequestError, type WorkspaceClient } from "../workspace-client";
import { PlanReport } from "./report";
import { PlanComparison } from "./comparison";

const time = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" });
const descriptions: Record<PlanKind, string> = { demand: "Kesimde biten günlük adetler; sıfır da açıkça kaydedilir.", incoming: "İsteğe bağlı; teyitli açık adet ve tahmini geliş günü.", policy: "İsteğe bağlı; paket ve asgari alım adedi." };
const sampleSource: PlanSource = { revision: "sample", file: "ornek-stok-kesimi.csv", date: sampleStockDate, skuCount: sampleStock.length };
const sampleInputs = parsePlanFiles(samplePlanFiles, new Set(sampleStock.map((s) => s.sku)), sampleStockDate).inputs;

function SettingsForm({ initial, busy, onSubmit, onDirty, children, label = "Planı hesapla" }: { initial: Settings; busy?: boolean; onSubmit: (settings: Settings) => void; onDirty?: () => void; children?: React.ReactNode; label?: string }) {
  const [budget, setBudget] = useState(tryText(initial.budget));
  const [reviewDays, setReviewDays] = useState(initial.reviewDays);
  const [percentile, setPercentile] = useState(initial.percentile);
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    try { const cents = parseCents(budget.trim().replace(",", ".")); setError(""); onSubmit({ budget: cents, reviewDays, percentile }); }
    catch { setError("Bütçeyi binlik ayırıcı olmadan en çok iki ondalıkla girin."); }
  }
  return <form className="studio-settings" onSubmit={submit}>
    {children}
    <div className="studio-settings-row">
      <label className="field-label"><span>Alım bütçesi (TRY)</span><input inputMode="decimal" type="text" required maxLength={12} value={budget} disabled={busy} onChange={(event) => { setBudget(event.target.value); onDirty?.(); }} /></label>
      <label className="field-label"><span>Gözden geçirme</span><select className="ledger-select" aria-label="Gözden geçirme" value={reviewDays} disabled={busy} onChange={(event) => { setReviewDays(Number(event.target.value) as Settings["reviewDays"]); onDirty?.(); }}>{reviewChoices.map((days) => <option value={days} key={days}>{days} gün</option>)}</select></label>
      <label className="field-label"><span>Tampon yüzdeliği</span><select className="ledger-select" aria-label="Tampon yüzdeliği" value={percentile} disabled={busy} onChange={(event) => { setPercentile(Number(event.target.value) as Settings["percentile"]); onDirty?.(); }}>{percentileChoices.map((p) => <option value={p} key={p}>%{p}</option>)}</select></label>
      <button type="submit" className="button button-primary" disabled={busy}><FileCheck2 size={16} />{busy ? "İşleniyor…" : label}</button>
    </div>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
  </form>;
}

function ExamplePlanner({ focus }: { focus?: string }) {
  const [settings, setSettings] = useState(sampleSettings);
  const report = useMemo(() => buildStockPlan(sampleStock, sampleStockDate, sampleInputs, settings), [settings]);
  return <>
    <DeskBanner tone="stock" label="TALEP VE BÜTÇE" icon={CalendarClock} title="Örnek alım senaryosu"
      text="Bütçeyi değiştirin; geciken tedarik, eksik gün, gözlenmiş sıfır ve erken stok açığının sepeti nasıl değiştirdiğini görün." />
    <section className="panel studio-form"><SectionTitle title="Senaryo varsayımları" caption="Bu örnek tarayıcıda hesaplanır; özel çalışma alanına kayıt bırakmaz." /><SettingsForm initial={settings} onSubmit={setSettings} label="Senaryoyu hesapla" /></section>
    <PlanReport report={report} focus={focus} tools={<button className="button button-neutral button-compact" type="button" onClick={() => downloadBlob("meridian-stok-ornek.csv", new Blob([planCsv({ source: sampleSource, report, files: [], digest: "sample", dataDigest: "sample" })], { type: "text/csv;charset=utf-8" }))}><Download size={15} /> Örnek plan CSV</button>} />
  </>;
}

function FilePicker({ kind, disabled, onPick }: { kind: PlanKind; disabled: boolean; onPick: (file?: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} className="sr-only" tabIndex={-1} type="file" accept=".csv,text/csv" disabled={disabled} aria-label={`${planLabels[kind]} CSV`} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; onPick(file); }} />
    <button type="button" className="button button-neutral button-compact" aria-label={`${planLabels[kind]} CSV dosyası seç`} disabled={disabled} onClick={() => input.current?.click()}><FileUp size={14} /> Dosya seç</button>
  </>;
}

type Draft = { settings: Settings; inventory: string; files: PlanFile[]; incomingSource?: "register" };
function PlanInput({ source, client, onSave, onRefresh, startInRegister }: { source: PlanSource; startInRegister: boolean; onRefresh: () => void; client: WorkspaceClient; onSave: (saved: SavedPlan, duplicate: boolean) => void }) {
  const [files, setFiles] = useState<Partial<Record<PlanKind, PlanFile>>>({});
  const [useRegister, setRegister] = useState(startInRegister);
  const [draft, setDraft] = useState<{ input: Draft; plan: PlanPreview } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  async function run(work: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    try { await work(controller.signal); }
    catch (e) { if (!controller.signal.aborted) { if (e instanceof WorkspaceRequestError && e.status === 409) setDraft(null); setError(e instanceof Error ? e.message : "Plan hazırlanamadı."); } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  function choose(kind: PlanKind, file?: File) {
    if (!file) return;
    setDraft(null); setFiles((prev) => ({ ...prev, [kind]: undefined }));
    void run(async (signal) => {
      if (!/\.csv$/i.test(file.name) || file.size > planFileLimit(kind)) throw new Error(`${kind === "demand" ? "2,3 MB" : "580 KB"} sınırında bir .csv seçin.`);
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); }
      catch { throw new Error("Dosya geçerli UTF-8 değil."); }
      if (!signal.aborted) setFiles((prev) => ({ ...prev, [kind]: { kind, name: file.name, csv: text } }));
    });
  }
  return <>
    <section className="panel studio-form">
      <SectionTitle title="Yeni alım planı" caption={`${source.file} · ${dateLabel(source.date, true)} · ${source.skuCount} SKU`}>
        <div className="studio-action-group"><button className="button button-neutral button-compact" type="button" disabled={busy} onClick={onRefresh}><RefreshCw size={14} /> Kesimi yenile</button>
        {source.date === sampleStockDate && source.skuCount === sampleStock.length && <button type="button" className="button button-neutral" disabled={busy} onClick={() => { setDraft(null); setError(""); setFiles(Object.fromEntries(samplePlanFiles.filter((f) => !useRegister || f.kind !== "incoming").map((file) => [file.kind, file]))); }}>Örnek plan dosyalarını seç</button>}</div>
      </SectionTitle>
      <SettingsForm initial={sampleSettings} busy={busy} onDirty={() => setDraft(null)} onSubmit={(settings) => { setDraft(null); void run(async (signal) => {
        const input: Draft = { settings, inventory: source.revision, files: planKinds.flatMap((kind) => files[kind] && !(useRegister && kind === "incoming") ? [files[kind]] : []),
          ...(useRegister ? { incomingSource: "register" } : {}), };
        const next: PlanPreview = await (await client("stock-plans", { signal, body: { action: "preview", ...input } })).json();
        if (!signal.aborted) setDraft({ input, plan: next });
      }); }}>
        <div className="ledger-file-grid">{planKinds.map((kind) => <div className="ledger-file" key={kind}>
          <strong>{planLabels[kind]}</strong><p>{descriptions[kind]}</p>
          {kind === "incoming" && <fieldset className="incoming-source" disabled={busy}><legend>Açık geliş kaynağı</legend>{([false, true] as const).map((register) => <label className="studio-check" key={String(register)}><input type="radio" name="incoming-source" checked={useRegister === register} onChange={() => { setRegister(register); setDraft(null); setError(""); }} />{register ? "Tedarik defteri" : "CSV (isteğe bağlı)"}</label>)}</fieldset>}
          {kind === "incoming" && useRegister ? <><p>Kesimde teyitli ve açık kalanlar alınır. CSV bu hesaba girmez.</p><TextLink href="/tedarik-defteri">Tedarik defterine git</TextLink></> : <><FilePicker kind={kind} disabled={busy} onPick={(file) => choose(kind, file)} />
          <button type="button" className="text-link" onClick={() => { const file = samplePlanFiles.find((f) => f.kind === kind)!; downloadCsv(file.name, file.csv); }}><Download size={14} /> Örnek CSV</button></>}
          {files[kind] && !(useRegister && kind === "incoming") && <div className="studio-selected-file"><span>{files[kind].name}</span><button type="button" className="text-link" disabled={busy} aria-label={`${planLabels[kind]} dosyasını kaldır`} onClick={() => { setDraft(null); setFiles((prev) => ({ ...prev, [kind]: undefined })); }}>Kaldır</button></div>}
        </div>)}</div>
      </SettingsForm>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    </section>
    {draft && <PlanReport report={draft.plan.report} heading="Plan ön izlemesi" key={draft.plan.digest} tools={<button type="button" className="button button-primary" disabled={busy} onClick={() => void run(async (signal) => {
      const result: { plan: SavedPlan; duplicate: boolean } = await (await client("stock-plans", { signal, body: { action: "save", ...draft.input, digest: draft.plan.digest } })).json();
      if (!signal.aborted) { setDraft(null); onSave(result.plan, result.duplicate); }
    })}><Save size={16} /> Planı kaydet</button>} />}
    {draft?.plan.files.map((file) => file.feed && <div className="panel studio-focus" key="inbound-preview"><span><strong>Tedarik defteri · {dateLabel(file.feed.cut, true)}</strong> · {file.count} teyitli açık kalem · {file.feed.excluded} kapsam dışı kalem hariç. Kaydetmeden önce dayanak tekrar kontrol edilir.</span></div>)}
    {draft && <p className="quality-note">Kaydetmek, bu ayarlar ve dosyalardan hesaplanan sonucu değişmez bir plan olarak saklar. Etkin stok kesimindeki son yeni plan, Operasyon merkezi stok dayanağı olur.</p>}
  </>;
}

function RegisterReceipt({ file, workspace }: { file: FileBasis; workspace: string }) {
  const feed = file.feed;
  if (!feed) return null;
  return <div><strong>Tedarik dayanağı · {dateLabel(feed.cut, true)}</strong><small>{feed.rules} · {file.count} açık kalem · {feed.excluded} kapsam dışı</small><code>{feed.evidenceSha256}</code>
    <details className="purchase-evidence"><summary>Sipariş sürümleri ({feed.orders.length})</summary>{feed.orders.length ? <ul>{feed.orders.map(({ id, revision }) => <li key={id}><TextLink href={`/tedarik-defteri?${new URLSearchParams({ workspace, order: id, revision: String(revision) })}`}>{purchaseRef(id)} · v{revision}</TextLink></li>)}</ul> : <p>Bu kesimde teyitli açık geliş yok.</p>}</details>
  </div>;
}

function PrivatePlanner({ client, workspace, planId, focus, startInRegister }: { workspace: string; client: WorkspaceClient; planId: string | null; focus?: string; startInRegister: boolean }) {
  const [view, setView] = useState<PlanningView | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(false);
  const [savingExport, setSavingExport] = useState(false);
  const [syncing, setSyncing] = useState(true);
  const active = useRef<AbortController | null>(null);
  const { setToast } = useWorkspace();
  const target = savedId ?? planId;
  useEffect(() => { setSavedId(null); setReceipt(false); }, [planId]);
  useEffect(() => {
    const controller = new AbortController(); setError(""); setSyncing(true);
    client(`stock-plans${target ? `?${new URLSearchParams({ plan: target })}` : ""}`, { signal: controller.signal }).then((r) => r.json())
      .then((data: PlanningView) => { if (!controller.signal.aborted) setView(data); })
      .catch((e) => { if (!controller.signal.aborted) { setView(null); setError(e.message); } })
      .finally(() => { if (!controller.signal.aborted) setSyncing(false); });
    return () => controller.abort();
  }, [client, target, reload]);
  useEffect(() => () => active.current?.abort(), []);
  const plan = view?.selected;
  const activeCut = !!plan && plan.source.revision === view?.stock?.revision;
  const staleFeed = view?.selectedFeedCurrent === false;
  async function exportSaved(plan: SavedPlan) {
    if (savingExport) return;
    setSavingExport(true); const controller = new AbortController(); active.current = controller;
    try {
      const blob = await (await client(`stock-plans/export?${new URLSearchParams({ plan: plan.receipt.id })}`, { signal: controller.signal })).blob();
      if (!controller.signal.aborted) downloadBlob(`meridian-stok-${plan.report.asOf}.csv`, blob);
    } catch (failure) { if (!controller.signal.aborted) setToast(failure instanceof Error ? failure.message : "Plan indirilemedi."); }
    finally { if (!controller.signal.aborted) setSavingExport(false); }
  }
  function onSave(result: SavedPlan, duplicate: boolean) {
    setSavedId(result.receipt.id); setView((previous) => previous ? { ...previous, selected: result } : previous); setReload((r) => r + 1);
    setToast(duplicate ? "Bu plan zaten kayıtlı. Yeni plan oluşturulmadı." : "Stok planı kaydedildi. Operasyon merkezi güncellendi.");
  }
  if (error && !view) return <><LedgerErrorNote>{error}</LedgerErrorNote><TextLink href="/stok-planlayici">Planlayıcıyı aç</TextLink></>;
  if (!view) return <div className="panel ledger-loading" role="status">Stok kaynağı kontrol ediliyor…</div>;
  return <>
    {syncing && <p className="sr-only" role="status">Stok kesimi ve planlar yenileniyor…</p>}
    {plan && <>
      <section className="panel workspace-callout"><span className="section-icon"><Fingerprint size={20} /></span><div><h2>Kayıtlı stok planı</h2><p>{time.format(new Date(plan.receipt.createdAt))} · {plan.source.file}{!activeCut ? " · Arşiv; etkin stok kesimi değişti" : staleFeed ? " · Arşiv; tedarik dayanağı değişti" : plan.receipt.id !== view.history[0]?.id ? " · Önceki plan; kuyruk son kaydı kullanır" : " · Operasyon merkezinin stok dayanağı"}</p></div><button type="button" className="button button-neutral" onClick={() => setReceipt(true)}>Plan makbuzu</button></section>
      <PlanReport key={`${plan.receipt.id}:${focus ?? ""}`} report={plan.report} focus={focus} tools={<div className="studio-action-group">{activeCut && plan.report.totals.spend > 0 && <TextLink href={`/nakit-takvimi?${new URLSearchParams({ workspace, purchase: plan.receipt.id })}`}>Sepeti nakitte test et</TextLink>}{activeCut && !staleFeed && plan.report.totals.spend > 0 && <TextLink href={`/tedarik-defteri?${new URLSearchParams({ workspace, plan: plan.receipt.id })}`}>Tedarik taslağı aç</TextLink>}<button type="button" className="button button-neutral button-compact" disabled={savingExport} onClick={() => void exportSaved(plan)}><Download size={15} /> Plan CSV indir</button></div>} />
      <PlanComparison key={plan.receipt.id} base={plan} choices={view.history} client={client} />
      {receipt && <Dialog title="Stok planı makbuzu" icon={Fingerprint} description={plan.report.rules} onClose={() => setReceipt(false)} variant="drawer"><div className="receipt-identifiers"><div><strong>Plan sürümü</strong><code>{plan.receipt.id}</code></div><div><strong>Stok sürümü</strong><code>{plan.source.revision}</code></div><div><strong>Plan özeti</strong><code>{plan.digest}</code></div><div><strong>Normalleştirilmiş veri dayanağı</strong><code>{plan.dataDigest}</code></div>{plan.files.map((file) => <div key={file.kind}><strong>{file.name} · {file.count} kayıt{file.feed && ` · Tedarik defteri · ${file.feed.cut}`}</strong><code>{file.sha256}</code></div>)}{plan.files.filter((f) => f.feed).map((file) => <RegisterReceipt key={file.kind} file={file} workspace={workspace} />)}</div></Dialog>}
    </>}
    {view.stock ? <PlanInput key={view.stock.revision} startInRegister={startInRegister || !!plan?.files.some((f) => f.feed)} source={view.stock} client={client} onSave={onSave} onRefresh={() => setReload((r) => r + 1)} /> : <section className="panel"><EmptyState title="Stok kesimi gerekli" icon={Layers3} text="Önce Entegrasyonlar’daki Stok şablonuyla bir kesim aktarın. Örnek planı denemek için aşağıdaki sentetik stok CSV’sini kullanın." link={{ href: "/entegrasyonlar#dosyalar", label: "Stok aktarımına git" }} /><div className="studio-empty-tools"><button type="button" className="button button-neutral" onClick={() => downloadCsv(sampleSource.file, sampleStockCsv)}><Download size={15} /> Örnek stok kesimi CSV</button></div></section>}
    {!!view.history.length && <section className="panel studio-history"><SectionTitle title="Saklanan stok planları" caption="Son 20 plan; stok kaynağı değişse bile aynı sonuç ve makbuz." /><ul className="studio-simple-list">{view.history.map((h, index) => <li key={h.id}><span><strong>{dateLabel(h.source.date, true)} · {amount(h.settings.budget)} bütçe</strong><small>{time.format(new Date(h.createdAt))} · {amount(h.spend)} sepet{index === 0 ? " · Son kayıt" : ""}</small></span><button className="text-link" type="button" onClick={() => { setSavedId(h.id); setReceipt(false); }}>Planı aç</button></li>)}</ul></section>}
  </>;
}

export function StockPlannerPage() {
  const { snapshot, signupAllowed, invalidateWorkspace } = useWorkspace();
  const query = useSearchParams();
  const workspace = snapshot?.workspace.id;
  const startInRegister = query.get("incoming") === "register";
  const rawSku = query.get("sku"), bound = query.get("workspace"), planId = query.get("plan");
  const focus = rawSku && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(rawSku) ? rawSku : undefined;
  const unavailable = (!!bound && bound !== workspace) || (!!planId && !workspace);
  const example = !bound && !planId && query.get("demo") === "1";
  const client = useMemo(() => workspace ? scopedClient(workspace, invalidateWorkspace) : null, [workspace, invalidateWorkspace]);
  return <div className="page-flow studio-page"><PageHeading eyebrow="TALEP VE STOK PLANLAMA" title="Stok planlayıcı" subtitle="Günlük gözlemleri, geliş tarihlerini ve alım bütçesini birleştirip izlenebilir bir sepet oluşturun."><TextLink href="/operasyon-merkezi">Operasyon merkezini aç</TextLink></PageHeading>
    {!snapshot && signupAllowed === null ? <section className="panel"><EmptyState title="Çalışma alanı kontrol ediliyor" text="Yükleme tamamlandığında planlayıcı açılır." icon={Truck} /></section>
      : unavailable ? <section className="panel"><EmptyState title="Bu plan özel çalışma alanına bağlı" text="Kayıtlı planı oluşturan çalışma alanında oturum açın. Örnek plan bu kaydın yerine gösterilmez." icon={LockKeyhole} /><div className="studio-empty-tools"><TextLink href="/calisma-alani">Hesap ve oturum</TextLink></div></section>
      : client && workspace && !example ? <PrivatePlanner workspace={workspace} key={`${workspace}:${planId ?? "new"}:${startInRegister}`} client={client} startInRegister={startInRegister} planId={planId} focus={focus} /> : <ExamplePlanner key={focus ?? "sample"} focus={focus} />}
  </div>;
}
