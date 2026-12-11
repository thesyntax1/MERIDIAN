"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Banknote, CircleAlert, Database, GitCompareArrows, Layers3, ListChecks, LockKeyhole, RefreshCw, Wallet } from "lucide-react";
import { channels, dateLabel, number, type Channel, type ChannelFilter } from "@/lib/commerce";
import { analysisDays, analysisHref } from "@/lib/analysis/query";
import { controlHandoffScope } from "@/lib/control/location";
import { controlHref } from "@/lib/control/query";
import { periodDays } from "@/lib/decision/location";
import { growthDays, growthHref } from "@/lib/growth/query";
import { auditHref } from "@/lib/ledger/audit-query";
import { orderHref } from "@/lib/ledger/order-links";
import type { LedgerScope, LedgerView } from "@/lib/ledger/contracts";
import { DeskBanner } from "../desk-banner";
import { identifierPattern, isLedgerDate, maxLedgerEvents } from "@/lib/ledger/model";
import type { BatchSummary } from "@/lib/ledger/reconcile";
import { StatCard } from "../stat-card";
import { EmptyState, PageHeading, TextLink } from "../ui";
import { useWorkspace } from "../workspace";
import { exampleClient, privateClient, type LedgerClient, type LedgerQuery } from "./client";
import { amount, LedgerErrorNote } from "./common";
import { EvidenceDrawer } from "./evidence";
import { LedgerImporter, LedgerReceipts } from "./imports";
import { Payments } from "./payments";
import { LedgerProfit } from "./profit";

type Tab = "cash" | "profit" | "imports";
type Anchor = { target: { id: string; channel: Channel }; scope: LedgerScope; initial?: BatchSummary };
type Jump = { scope: LedgerScope; anchor?: Anchor; sku?: string; tab: Tab };
const jumpParams = ["version", "from", "to", "channel", "batch", "batchChannel", "tab", "sku"];
function jumpFrom(q: Pick<URLSearchParams, "get">, example: boolean): Jump | null {
  const v = q.get("version"), from = q.get("from"), to = q.get("to"), channel = q.get("channel") as ChannelFilter;
  const version = Number(v);
  if (!v || !/^\d{1,5}$/.test(v) || version < 1 || version > maxLedgerEvents || (example && version !== 1) || !from || !to || !isLedgerDate(from) || !isLedgerDate(to) || from > to || (channel !== "all" && !channels.includes(channel))) return null;
  const scope = { version, from, to, channel };
  const batch = q.get("batch"), batchChannel = (q.get("batchChannel") ?? channel) as Channel;
  const sku = q.get("sku"), tab = q.get("tab") ?? "cash";
  if ((tab !== "cash" && tab !== "profit") || (sku !== null && !identifierPattern.test(sku))) return null;
  if (!batch && q.get("batchChannel") !== null) return null;
  if (batch !== null && (!identifierPattern.test(batch) || !channels.includes(batchChannel) || (channel !== "all" && channel !== batchChannel))) return null;
  return { scope, tab, sku: sku ?? undefined, anchor: batch ? { target: { id: batch, channel: batchChannel }, scope } : undefined };
}
const tabs = [{ id: "cash", label: "Hakedişler", icon: GitCompareArrows }, { id: "profit", label: "Kârlılık", icon: Wallet }, { id: "imports", label: "Aktarımlar", icon: ListChecks }] as const;

function DateScope({ view: { scope, bounds }, disabled, apply }: { view: LedgerView; disabled: boolean; apply: (patch: LedgerQuery) => void }) {
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [channel, setChannel] = useState(scope.channel);
  const [error, setError] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault(); setError("");
    if (!isLedgerDate(from) || !isLedgerDate(to) || from > to) { setError("Başlangıç ve kesim tarihleri sıralı ve 2000–2099 arasında olmalı."); return; }
    apply({ from, to, channel, batchPage: 1, openPage: 1, skuPage: 1, skuRecordPage: 1 });
  }
  return <form onSubmit={submit} className="ledger-filter">
    <label className="field-label"><span>Başlangıç</span><input type="date" required value={from} disabled={disabled} onChange={(event) => setFrom(event.target.value)} /></label>
    <label className="field-label"><span>Kesim günü (dahil)</span><input type="date" required value={to} disabled={disabled} onChange={(event) => setTo(event.target.value)} /></label>
    <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Kanal" value={channel} disabled={disabled} onChange={(event) => setChannel(event.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((item) => <option key={item}>{item}</option>)}</select></label>
    <button type="submit" className="button button-neutral" disabled={disabled}>Uygula</button>
    <button type="button" className="text-link" disabled={disabled} onClick={() => { setError(""); setFrom(bounds.from); setTo(bounds.to); apply({ ...bounds, channel, batchPage: 1, openPage: 1, skuPage: 1, skuRecordPage: 1 }); }}>Tüm tarihler</button>
    {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
  </form>;
}

function LedgerStats({ view }: { view: LedgerView }) {
  const { profit: { totals: p }, cash: { totals: c } } = view;
  return <div className="kpi-grid ledger-stats">
    <StatCard featured label="Kayıtlı sonuç" value={amount(p.result)} icon={Wallet} caption={p.missingCostLines > 0 ? `${number(p.missingCostLines)} kalemde maliyet eksik` : "Dönemin satış, iade ve giderleri"} />
    <StatCard label="Kayıtlı banka neti" value={amount(c.bankInPeriod)} icon={Banknote} caption={`${number(c.transferCountInPeriod)} dönem içi banka hareketi`} />
    <StatCard label="Ekstrede düşük kalan" value={amount(c.comparablePlatform ? c.platformBelow : null)} icon={GitCompareArrows} caption={c.comparablePlatform ? `${c.comparablePlatform} kıyaslandı · ${amount(c.platformAbove)} fazla` : "Karşılaştırılabilir hakediş yok"} />
    <StatCard label="Bankada düşük kalan" value={amount(c.comparableBank ? c.bankBelow : null)} icon={CircleAlert} caption={c.comparableBank ? `${c.comparableBank} kıyaslandı · ${amount(c.bankAbove)} fazla` : "Karşılaştırılabilir hareket yok"} />
  </div>;
}

function LedgerBoard({ client, example, workspace, jump }: { client: LedgerClient; example: boolean; workspace?: string; jump: Jump | null }) {
  const { setToast } = useWorkspace();
  const [view, setView] = useState<LedgerView | null>(null);
  const [query, setQuery] = useState<LedgerQuery>(() => jump ? { ...jump.scope, sku: jump.sku } : {});
  const [tab, setTab] = useState<Tab>(jump?.tab ?? "cash");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState<Anchor | null>(jump?.anchor ?? null);

  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError("");
    client.view(query, controller.signal).then((report) => { if (!controller.signal.aborted) setView(report); })
      .catch((failure) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Rapor yüklenemedi."); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [client, query]);

  function update(patch: LedgerQuery) {
    if (!view) return;
    setQuery({ ...view.scope, sku: view.profit.focusSku ?? undefined, status: view.cash.status, batchPage: view.cash.batches.page, skuPage: view.profit.skus.page, skuRecordPage: view.profit.focusRecords?.page, openPage: view.cash.open.page, ...patch });
  }
  function version(version: number) { setTab("cash"); setQuery({ version }); }
  const currentTab = !view?.eventCount && client.preview ? "imports" : tab;
  return <>
    {error && <div className="ledger-load-error"><LedgerErrorNote>{error}</LedgerErrorNote><button type="button" className="button button-neutral" onClick={() => setQuery({ ...query })}><RefreshCw size={15} /> Tekrar dene</button></div>}
    {!view && busy && <div className="panel ledger-loading" role="status">Finans defteri hazırlanıyor…</div>}
    {view && <>
      <section className="panel ledger-scope" aria-label="Defter kapsamı" aria-busy={busy}>
        <div className="ledger-scope-head"><div><Layers3 size={18} /><span><strong>{example ? "Sentetik çalışma" : view.scope.version ? `Defter v${view.scope.version}` : "Boş finans defteri"}</strong><small>{view.rules} · {number(view.eventCount)} olay {view.eventCount > 0 && `· Kesim ${dateLabel(view.scope.to, true)}`}</small></span></div>
          {!example && <div className="ledger-scope-tools">
            {view.history.length > 1 && <label className="field-label"><span>Görüntülenen sürüm</span><select className="ledger-select" aria-label="Görüntülenen sürüm" value={view.scope.version} disabled={busy} onChange={(event) => version(Number(event.target.value))}>
              {!view.history.some((v) => v.version === view.scope.version) && <option value={view.scope.version}>v{view.scope.version}</option>}{view.history.map((entry) => <option key={entry.version} value={entry.version}>v{entry.version}{entry.version === view.head ? " · Güncel" : ""}</option>)}
            </select></label>}
            <button type="button" className="button button-neutral" disabled={busy} onClick={() => setQuery({})}><RefreshCw size={15} /> {busy ? "Hazırlanıyor…" : "Güncel defteri getir"}</button>
          </div>}
        </div>
        {!!view.eventCount && <DateScope view={view} key={`${view.scope.version}:${view.scope.from}:${view.scope.to}:${view.scope.channel}`} disabled={busy} apply={update} />}
      </section>
      {view.eventCount > 0 && <>
        <LedgerStats view={view} />
        <div className="ledger-view-nav"><div className="ledger-tabs segmented" aria-label="Finans defteri görünümü">{tabs.filter((item) => item.id !== "imports" || client.preview).map(({ id, label, icon: Icon }) => <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={currentTab === id}><Icon size={16} /> {label}</button>)}</div>
          <TextLink href={orderHref({ workspace, demo: example, scope: view.scope })}>Bu kesimdeki siparişler</TextLink><TextLink href={auditHref({ workspace, demo: example, scope: view.scope })}>Bu kesimde kâr denetimi</TextLink>
          <TextLink href={analysisHref("channels", workspace ? { workspace } : { demo: true }, { scope: workspace && periodDays(view.scope) <= analysisDays ? view.scope : undefined })}>{workspace ? "Kanal radarı" : "Ayrı örnek kanal radarı"}</TextLink>
          <TextLink href={controlHref("close", workspace ? { workspace } : { demo: true }, { scope: workspace ? controlHandoffScope(view.scope) : undefined })}>{workspace ? "Kapanış kontrolünü aç" : "Ayrı örnek kapanış kontrolü"}</TextLink>
          <TextLink href={growthHref("costs", workspace ? { workspace } : { demo: true }, { scope: workspace && periodDays(view.scope) <= growthDays ? view.scope : undefined })}>{workspace ? "Maliyet kuyruğu" : "Ayrı örnek maliyet kuyruğu"}</TextLink></div>
      </>}
      <div className="ledger-tab-content" aria-busy={busy}>
        {currentTab === "cash" && <Payments view={view} client={client} busy={busy} update={update} onBatch={(batch) => setChosen({ target: batch, initial: batch, scope: view.scope })} />}
        {currentTab === "profit" && <LedgerProfit view={view} client={client} busy={busy} boundary={{ workspace, demo: example }} onRecordPage={(skuRecordPage) => update({ skuRecordPage })} onPage={(skuPage) => update({ skuPage })} onClearSku={() => update({ sku: undefined, skuPage: 1, skuRecordPage: 1 })} />}
        {currentTab === "imports" && client.preview && <><LedgerImporter client={client} empty={view.head === 0} onSaved={(result) => { setQuery({ version: result.version }); setTab("cash"); setToast(result.receipt ? `Defter v${result.version} kaydedildi.` : "Tekrar kayıtlar eklenmedi."); }} /><LedgerReceipts view={view} onVersion={version} /></>}
      </div>
    </>}
    {chosen && <EvidenceDrawer client={client} target={chosen.target} initial={chosen.initial} scope={chosen.scope} boundary={{ workspace, demo: example }} onClose={() => setChosen(null)} />}
  </>;
}

export function LedgerWorkbench() {
  const query = useSearchParams();
  const { snapshot, signupAllowed, invalidateWorkspace } = useWorkspace();
  const [example, setExample] = useState(false);
  const workspace = snapshot?.workspace.id;
  const bound = query.get("workspace"), demo = query.get("demo");
  const isExample = !workspace || (!bound && (example || demo === "1"));
  const wrongWorkspace = bound !== null && bound !== "" && bound !== workspace;
  const client = useMemo(() => isExample || !workspace ? exampleClient() : privateClient(workspace, invalidateWorkspace), [isExample, workspace, invalidateWorkspace]);
  const jump = jumpFrom(query, isExample);
  const invalidLink = ["workspace", "demo", ...jumpParams].some((key) => query.getAll(key).length > 1)
    || bound === "" || (demo !== null && (demo !== "1" || bound !== null))
    || (jumpParams.some((key) => query.has(key)) && (!jump || (bound === null && demo === null)));
  return <div className="page-flow ledger-workbench">
    <PageHeading eyebrow="OLAY BAZLI FİNANS MOTORU" title="Finans defteri" subtitle="Siparişten paranın bankaya girişine kadar her tutarı kaynağına bağlayın.">
      <TextLink href="/operasyon-merkezi">Bulguları incele</TextLink><TextLink href="/nakit-takvimi">Vade ve nakit planı</TextLink>
      {workspace && demo === "1" && <TextLink href="/finans-defteri">Özel deftere dön</TextLink>}
      {workspace && !bound && demo !== "1" && <button className="button button-neutral" type="button" onClick={() => setExample((current) => !current)}>{example ? "Özel deftere dön" : "Örnek senaryoyu aç"}<ArrowRight size={15} /></button>}
    </PageHeading>
    {!snapshot && signupAllowed === null ? <section className="panel"><EmptyState title="Çalışma alanı hazırlanıyor" text="Oturum kontrol ediliyor; ardından defter açılır." icon={Database} /></section> : wrongWorkspace ? <section className="panel"><EmptyState title="Bu dayanak özel çalışma alanına bağlı" text="İncelemeyi oluşturan çalışma alanında oturum açın. Örnek defter bu kaydın yerine gösterilmez." icon={LockKeyhole} /><div className="studio-empty-tools"><TextLink href="/calisma-alani">Hesap ve oturum</TextLink></div></section> : invalidLink ?
      <section className="panel"><EmptyState title="Geçerli bir defter bağlantısı gerekli" text="İncelemeyi kaynak ekranından yeniden açın. Farklı bir dönem veya defter sürümü gösterilmedi." icon={Layers3} link={{ href: "/finans-defteri", label: "Finans defterine dön" }} /></section> : <>
      {isExample && <DeskBanner tone="finance" label="HAKEDİŞ VE BANKA" title="Örnek finans defteri" icon={Database} showLink={!workspace}
        text="Sentetik Trendyol senaryosu: kısmi iadeler, bölünen hakediş, satır farkları ve banka farkı. Özel verinize eklenmez." />}
      <LedgerBoard client={client} key={`${isExample ? "sample" : workspace}:${query.toString()}`} example={isExample} workspace={!isExample ? workspace : undefined} jump={jump} />
    </>}
  </div>;
}
