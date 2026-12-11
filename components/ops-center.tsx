"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, BookOpenCheck, CalendarClock, CheckCircle2, ClipboardList, Clock3, Download, Link2, LockKeyhole, Package, RefreshCw, Truck } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { DeskBanner } from "./desk-banner";
import { opsHref, queueLocation, queueMode } from "@/lib/ops/location";
import { allowedTransitions, opsDomains, queueFilters, type CaseCommand, type CaseDetail, type CaseItem, type CaseState, type QueueView } from "@/lib/ops/model";
import { caseLabels, decisionTime, domainLabels, filterLabels, metricText, sourceHref } from "@/lib/ops/presentation";
import { exampleCase, exampleQueue } from "@/lib/ops/sample";
import { CaseSeverity, CaseStatus } from "./ops-badges";
import { StatCard } from "./stat-card";
import { LedgerErrorNote, Pages } from "./ledger/common";
import { Dialog, EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { downloadBlob, useWorkspace } from "./workspace";
import { scopedClient, WorkspaceRequestError, type WorkspaceClient } from "./workspace-client";

function CaseForm({ item, client, draft, setDraft, onChange, onRefresh }: { item: CaseItem; client: WorkspaceClient; draft: string; setDraft: (text: string) => void; onChange: () => void; onRefresh: () => void }) {
  const available = allowedTransitions[item.status as CaseState];
  const [status, setStatus] = useState(available[0]);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [stale, setStale] = useState(false);
  const retry = useRef<{ basis: string; id: string } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy || stale) return;
    if ([...draft.trim()].length < 4) { setError("En az dört karakter açıklama yazın."); return; }
    const controller = new AbortController(); running.current = controller;
    const expected = { key: item.finding.key, fingerprint: item.fingerprint, revision: item.revision, status, note: draft.trim() };
    const basis = JSON.stringify(expected);
    if (!retry.current || retry.current.basis !== basis) retry.current = { basis, id: crypto.randomUUID() };
    const body: CaseCommand = { ...expected, requestId: retry.current.id };
    setError(""); setBusy(true);
    try { await client("cases", { signal: controller.signal, body }); if (!controller.signal.aborted) { setDraft(""); onChange(); } }
    catch (failure) { if (!controller.signal.aborted) {
      setStale(failure instanceof WorkspaceRequestError && (failure.status === 409 || failure.status === 404));
      setError(failure instanceof Error ? failure.message : "İnceleme kaydedilemedi.");
    } }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <form className="ops-form" onSubmit={submit}>
    <h3>Durumu güncelle</h3>
    <label className="field-label"><span>Yeni durum</span><select aria-label="Yeni durum" className="ledger-select" value={status} disabled={busy} onChange={(e) => setStatus(e.target.value as CaseState)}>{available.map((s) => <option key={s} value={s}>{caseLabels[s][0]}</option>)}</select></label>
    <label className="field-label"><span>İnceleme notu</span><textarea aria-label="İnceleme notu" disabled={busy} required minLength={4} maxLength={500} rows={3} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Kontrol ettiğiniz dayanağı veya takip gerekçesini yazın." /></label>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    {stale ? <button type="button" className="button button-neutral" onClick={onRefresh}>Yeni dayanağı yükle, notu koru</button> : <button type="submit" className="button button-primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Durumu kaydet"}</button>}
  </form>;
}

function CaseDrawer({ caseKey, initial, client, workspace, onClose, onChange }: { caseKey: string; initial: CaseItem | null; workspace?: string; client: WorkspaceClient | null; onClose: () => void; onChange: () => void }) {
  const [result, setResult] = useState<CaseDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!client);
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController(); setLoading(true); setError("");
    client(`cases?${new URLSearchParams({ case: caseKey })}`, { signal: controller.signal }).then((r) => r.json())
      .then((value: CaseDetail) => { if (!controller.signal.aborted) setResult(value); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [client, caseKey, refresh]);
  const exportTask = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false), [exportError, setExportError] = useState("");
  useEffect(() => () => exportTask.current?.abort(), []);
  const [share, setShare] = useState(""), [copied, setCopied] = useState(false);
  const shareField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (share) { shareField.current?.focus({ preventScroll: true }); shareField.current?.select(); } }, [share]);
  const item = result?.item ?? initial;
  async function copyLink() {
    const url = new URL(opsHref({ workspace, demo: !client, caseKey }), window.location.origin).href;
    try { await navigator.clipboard.writeText(url); setShare(""); setCopied(true); }
    catch { setCopied(false); if (share === url) { shareField.current?.focus(); shareField.current?.select(); } else setShare(url); }
  }
  async function exportJournal() {
    if (!client || exporting) return;
    const controller = new AbortController(); exportTask.current = controller; setExporting(true); setExportError("");
    try {
      const file = await (await client(`cases/export?${new URLSearchParams({ case: caseKey })}`, { signal: controller.signal })).blob();
      if (!controller.signal.aborted) downloadBlob("meridian-inceleme-gecmisi.csv", file);
    } catch (failure) { if (!controller.signal.aborted) setExportError(failure instanceof Error ? failure.message : "Geçmiş indirilemedi."); }
    finally { if (!controller.signal.aborted) setExporting(false); }
  }
  if (!item) return <Dialog title="İnceleme kaydı" onClose={onClose} variant="drawer" icon={ClipboardList}>
    {loading ? <p className="muted" role="status">Bulgu ve karar geçmişi okunuyor…</p> : <>
      <LedgerErrorNote>{error || "Bu örnek bulgu bulunamadı."}</LedgerErrorNote>
      {client && <button type="button" className="button button-neutral" onClick={() => setRefresh((r) => r + 1)}>Tekrar dene</button>}
    </>}
  </Dialog>;
  const f = item.finding;
  return <Dialog title={f.title} description={`${f.subject} · ${domainLabels[f.domain]}`} onClose={onClose} variant="drawer" icon={ClipboardList}>
    <div className="ops-drawer">
      <div className="ops-tags"><CaseSeverity severity={f.severity} /><CaseStatus state={item.status} />{item.evidenceChanged && <span className="badge badge-amber">Dayanak değişti</span>}</div>
      <p>{f.detail}</p><div className="ops-suggestion"><strong>İlk kontrol</strong><p>{f.action}</p><TextLink href={sourceHref(f.source, workspace)}>Sürümüne bağlı dayanağı aç</TextLink></div>
      <dl className="detail-list"><div><dt>Bulgu ölçüsü</dt><dd>{metricText(f.metric)}</dd></div><div><dt>İnceleme sürümü</dt><dd>{item.revision}</dd></div></dl>
      {item.evidenceChanged && <p className="quality-note">Önceki karar eski dayanağa ait. Geçmiş korunur, güncel bulgu yeniden açık sayılır.</p>}
      {item.status === "retired" && <p className="quality-note">Son etkin kaynaklarda bu bulgu üretilmedi. Bu, otomatik çözüm veya geçmişteki tutarın doğrulanması değildir.</p>}
      {loading && <p role="status">İnceleme geçmişi yükleniyor…</p>}
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      <div className="studio-action-group">
        {client && <button type="button" className="button button-neutral button-compact" disabled={loading} onClick={() => setRefresh((r) => r + 1)}><RefreshCw size={14} /> Bulguyu yenile</button>}
        <button type="button" className="button button-neutral button-compact" onClick={() => void copyLink()} title="Güncel bulguyu açar; kayıt sürümünü sabitlemez."><Link2 size={14} /> Bulgu bağlantısını kopyala</button>
      </div>
      {copied && <p className="muted" role="status">Güncel bulgu bağlantısı kopyalandı.</p>}
      {share && <label className="field-label"><span>Güncel bulgu bağlantısı</span><input className="ledger-select ops-share" type="text" ref={shareField} readOnly value={share} /><small className="muted">Bağlantıyı kopyalayın. Özel kayıt, yalnız ait olduğu alanda açılır.</small></label>}
      {client && result && item.status !== "retired" && !loading && !error && <CaseForm key={`${item.revision}:${item.fingerprint}`} item={item} client={client} draft={draft} setDraft={setDraft} onRefresh={() => { setRefresh((r) => r + 1); onChange(); }} onChange={() => { setRefresh((r) => r + 1); onChange(); }} />}
      {!client && <div className="detail-note">Örnek kuyruk salt okunur. Notlar ve durumlar yalnız özel alanda kaydedilir.</div>}
      {!!result?.events.length && <button type="button" className="button button-neutral button-compact" disabled={exporting} onClick={() => void exportJournal()}><Download size={14} /> Karar geçmişi CSV</button>}
      {exportError && <LedgerErrorNote>{exportError}</LedgerErrorNote>}
      {result && <section className="ops-timeline"><h3>İnceleme geçmişi</h3>{!result.events.length ? <p>Henüz karar kaydı yok.</p> : <ol>{result.events.map((e) => <li key={e.revision}><strong>{caseLabels[e.from][0]} → {caseLabels[e.status][0]}</strong><small>{decisionTime.format(new Date(e.createdAt))} · {e.actor}</small><p>{e.note}</p><TextLink href={sourceHref(e.finding.source, workspace)}>Karar anındaki dayanak</TextLink></li>)}</ol>}</section>}
    </div>
  </Dialog>;
}

function CaseBoard({ client, workspace, scope }: { client: WorkspaceClient | null; workspace?: string; scope: ReturnType<typeof queueLocation> }) {
  const { filter, domain, page, caseKey } = scope;
  const scopeKey = `${filter}:${domain}:${page}`;
  function updateQuery(values: Record<string, string | null>, action: "push" | "replace" | "open-case" = "push") {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(values)) {
      if (value === null) url.searchParams.delete(key); else url.searchParams.set(key, value);
    }
    if (url.href !== window.location.href) {
      const path = `${url.pathname}${url.search}${url.hash}`;
      if (action === "replace") window.history.replaceState(null, "", path);
      else window.history.pushState(action === "open-case" ? { meridianOpsCase: path } : null, "", path);
    }
  }
  const [refresh, setRefresh] = useState(0), [report, setReport] = useState<{ scope: string; view: QueueView } | null>(null);
  const [initial, setInitial] = useState<CaseItem | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(!!client);
  const example = useMemo(() => client ? null : exampleQueue(filter, domain, page), [client, filter, domain, page]);
  useEffect(() => {
    if (!client) return;
    const controller = new AbortController(); setBusy(true); setError("");
    client(`cases?${new URLSearchParams({ filter, domain, page: String(page) })}`, { signal: controller.signal }).then((r) => r.json())
      .then((value: QueueView) => { if (!controller.signal.aborted) setReport({ scope: scopeKey, view: value }); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [client, filter, domain, page, refresh, scopeKey]);
  const view = report?.scope === scopeKey ? report.view : example;
  const selection = caseKey ? (initial?.finding.key === caseKey ? initial : client ? null : exampleCase(caseKey)) : null;
  function openCase(item: CaseItem) {
    setInitial(item);
    updateQuery({ case: item.finding.key, workspace: workspace ?? null, demo: client ? null : "1" }, "open-case");
  }
  function closeCase() {
    setInitial(null);
    const { pathname, search, hash } = window.location;
    if (window.history.state?.meridianOpsCase === `${pathname}${search}${hash}`) window.history.back();
    else updateQuery({ case: null }, "replace");
  }
  const v = view?.counts;
  return <>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
    {view && v && <>
      <section className={`panel ops-sources${view.sources.purchases ? " ops-with-purchases" : view.sources.cash ? " ops-with-cash" : ""}`} aria-label="Operasyon dayanakları">
        <div><BookOpenCheck size={18} /><span><strong>{view.sources.ledgerVersion ? `Finans defteri v${view.sources.ledgerVersion}` : "Finans defteri bekleniyor"}</strong><small>{view.sources.ledgerCut ? `Kayıt kesimi ${dateLabel(view.sources.ledgerCut, true)}` : "Özel deftere kaynak kayıt ekleyin"}</small></span><TextLink href="/finans-defteri">Defter</TextLink></div>
        <div><Package size={18} /><span><strong>{view.sources.stock ? (view.sources.stock.fresh ? `Plan kesimi · ${dateLabel(view.sources.stock.date)}` : "Planın dayanağı güncel değil") : "Kayıtlı stok planı yok"}</strong><small>{view.sources.stock?.fresh ? "Bu kesimden stok bulguları üretildi" : "Etkin stok kesimi ve tedarik dayanağıyla yeni plan gerekli"}</small></span><TextLink href={view.sources.stock?.id ? `/stok-planlayici?${new URLSearchParams({ plan: view.sources.stock.id, ...(workspace ? { workspace } : {}) })}` : "/stok-planlayici"}>Planlayıcı</TextLink></div>
        {view.sources.cash && <div><CalendarClock size={18} /><span><strong>{view.sources.cash.fresh ? `Nakit takibi · ${dateLabel(view.sources.cash.date)}` : "Nakit takibi güncel değil"}</strong><small>{view.sources.cash.fresh ? "Takibe alınan kasa varsayımı" : "Kaynaklar değişti; yeni senaryo gerekli"}</small></span><TextLink href={`/nakit-takvimi?${new URLSearchParams({ scenario: view.sources.cash.id, ...(workspace ? { workspace } : {}) })}`}>Takvim</TextLink></div>}
        {view.sources.purchases && <div><Truck size={18} /><span><strong>Teyitli tedarik</strong><small>{number(view.sources.purchases.open)} açık · {number(view.sources.purchases.late)} gecikmiş sipariş</small></span><TextLink href="/tedarik-defteri">Defter</TextLink></div>}
      </section>
      <div className="kpi-grid studio-stats">
        <StatCard featured={v.critical ? "warning" : true} label="Açık bulgu" value={number(v.open)} icon={ClipboardList} caption={`${number(v.critical)} etkin kritik`} />
        <StatCard label="İnceleniyor" value={number(v.investigating)} icon={AlertCircle} caption="Karar notu geçmişte saklanır" />
        <StatCard label="Beklemede" value={number(v.waiting)} icon={Clock3} caption="Belge veya takip bekleyen" />
        <StatCard label="Çözüldü" value={number(v.resolved)} icon={CheckCircle2} caption={`${number(v.retired)} kayıt artık güncel kontrolde yok`} />
      </div>
    </>}
    <section className="panel ops-board" aria-busy={busy}>
      <SectionTitle title="İnceleme kuyruğu" caption="Finans, stok, nakit ve tedarik riskleri ayrı dayanaklarla, önem sırasıyla.">
        {client && <button type="button" className="button button-neutral button-compact" disabled={busy} onClick={() => setRefresh((r) => r + 1)}><RefreshCw size={15} /> Kuyruğu yenile</button>}
      </SectionTitle>
      <div className="studio-table-tools">
        <label className="field-label"><span>İnceleme filtresi</span><select aria-label="İnceleme filtresi" className="ledger-select" value={filter} disabled={busy} onChange={(e) => updateQuery({ filter: e.target.value === "active" ? null : e.target.value, page: null })}>{queueFilters.map((f) => <option key={f} value={f}>{filterLabels[f]}</option>)}</select></label>
        <label className="field-label"><span>Alan</span><select aria-label="Bulgu alanı" className="ledger-select" value={domain} disabled={busy} onChange={(e) => updateQuery({ domain: e.target.value === "all" ? null : e.target.value, page: null })}><option value="all">Tümü</option>{opsDomains.map((d) => <option key={d} value={d}>{domainLabels[d]}</option>)}</select></label>
        {(filter !== "active" || domain !== "all" || page > 1) && <button type="button" className="button button-neutral button-compact" onClick={() => updateQuery({ filter: null, domain: null, page: null })}>Filtreleri sıfırla</button>}
        {view && <span className="ops-match-count" aria-live="polite">{number(view.items.count)} bulgu</span>}
      </div>
      {!view && !error && <p className="ledger-loading" role="status">Kaynaklar değerlendiriliyor…</p>}
      {view && (!view.items.count ? <EmptyState title="Bu görünümde bulgu yok" text={view.sources.ledgerVersion || view.sources.stock?.fresh || view.sources.cash?.fresh || view.sources.purchases?.open ? "Diğer durumları kontrol edin veya yeni kaynakla kuyruğu yenileyin." : "Finans defterine kayıt, stok kesimine plan veya nakit takibine senaryo ekleyin. Örnek bulgular özel alana karışmaz."} icon={ClipboardList} /> : <>
        <ul className="ops-items">{view.items.items.map((item) => <li key={item.finding.key}><button type="button" className="ops-row" onClick={() => openCase(item)} aria-label={`${item.finding.title}: ${item.finding.subject}`}>
          <span className="section-icon">{item.finding.domain === "stock" ? <Package size={17} /> : item.finding.domain === "cash" ? <CalendarClock size={17} /> : item.finding.domain === "purchase" ? <Truck size={17} /> : <BookOpenCheck size={17} />}</span><span className="ops-row-copy"><strong>{item.finding.title}</strong><small>{item.finding.subject}</small></span>
          <span className="ops-metric">{metricText(item.finding.metric)}</span><span className="ops-tags"><CaseSeverity severity={item.finding.severity} /><CaseStatus state={item.status} />{item.evidenceChanged && <span className="badge badge-amber">Dayanak değişti</span>}</span><ArrowRight size={16} className="ops-arrow" />
        </button></li>)}</ul><Pages result={view.items} onPage={(value) => updateQuery({ page: value === 1 ? null : String(value) })} label="İnceleme kuyruğu" busy={busy} />
      </>)}
      <div className="ledger-table-note">Bir durumu çözülmüş işaretlemek kaynak tutarını değiştirmez. İlgili dayanak değiştiğinde bulgu yeniden açılır. Eksik veri kayıp olarak sayılmaz.</div>
    </section>
    {caseKey && <CaseDrawer key={caseKey} caseKey={caseKey} initial={selection} client={client} workspace={workspace} onClose={closeCase} onChange={() => setRefresh((r) => r + 1)} />}
  </>;
}

export function OperationsCenter() {
  const query = useSearchParams(), scope = queueLocation(query);
  const { snapshot, signupAllowed, invalidateWorkspace } = useWorkspace();
  const workspace = snapshot?.workspace.id;
  const mode = queueMode(scope, workspace, !!snapshot || signupAllowed !== null);
  const privateId = mode === "private" ? workspace : undefined;
  const client = useMemo(() => privateId ? scopedClient(privateId, invalidateWorkspace) : null, [privateId, invalidateWorkspace]);
  return <div className="page-flow studio-page"><PageHeading eyebrow="OPERASYON VE DENETİM" title="Operasyon merkezi" subtitle="Riskleri kaynak sürümüne bağlı incelemelere dönüştürün. Her kararın izi kalsın."><TextLink href="/brifing">Çalışma brifingi</TextLink><TextLink href="/nakit-takvimi">Nakit takvimi</TextLink></PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "mismatch" || mode === "invalid" ?
      <section className="panel"><EmptyState title={mode === "mismatch" ? "Bu bulgu başka bir çalışma alanına bağlı" : "Geçerli bir bulgu bağlantısı gerekli"} icon={LockKeyhole}
        text={mode === "mismatch" ? "Kaydın ait olduğu alanda oturum açın. Başka bir alanın veya örnek kuyruğun bulgusu bu bağlantının yerine gösterilmez." : "Brifingden ya da inceleme kuyruğundan bulguyu tekrar açın."}
        link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: "/operasyon-merkezi", label: "Kuyruğa dön" }} /></section> : <>
      {!client && <DeskBanner tone="ops" label="SALT OKUNUR" icon={ClipboardList} title="Örnek operasyon kuyruğu"
        text="Sentetik finans defteri ve stok planı aynı kurallarla değerlendirilir. Kayıtlar özel kuyruğa yazılmaz." showLink={!workspace} />}
      <CaseBoard client={client} workspace={privateId} key={privateId ?? "sample"} scope={scope} />
    </>}
  </div>;
}
