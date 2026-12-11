"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CheckCircle2, ChevronRight, ClipboardCheck, Download, FilePlus2, LockKeyhole, PackageCheck, RefreshCw, Truck, Wallet } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { DeskBanner } from "../desk-banner";
import { maxPlanSkus } from "@/lib/replenishment/model";
import { isLedgerDate } from "@/lib/ledger/model";
import { purchaseSkuPattern } from "@/lib/purchases/input";
import { purchaseBoard } from "@/lib/purchases/journal";
import { maxPurchaseLines, purchaseStatuses, type DraftOption, type PurchaseDetail, type PurchaseStatus, type PurchaseView } from "@/lib/purchases/model";
import { purchaseSampleDay, samplePositions } from "@/lib/purchases/sample";
import { StatCard } from "../stat-card";
import { amount, LedgerErrorNote, Pages } from "../ledger/common";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient, type WorkspaceClient } from "../workspace-client";
import { OrderBadge, PurchaseDrawer, purchaseStates } from "./detail";

type Filter = PurchaseStatus | "all" | "open" | "late";
type Chosen = { id: string; revision: number | null };

function Board({ data, filter, q, setFilter, setQ, onPage, onOpen, busy, tools }: { data: Pick<PurchaseView, "items" | "totals" | "vendors" | "today">; filter: Filter; q: string;
  setFilter: (v: Filter) => void; setQ: (v: string) => void; onPage: (v: number) => void; onOpen: (id: string) => void; busy?: boolean; tools?: React.ReactNode }) {
  const [tab, setTab] = useState<"orders" | "vendors">("orders");
  const { totals, vendors, items, today } = data;
  return <>
    <div className="kpi-grid studio-stats purchase-stats">
      <StatCard label="Tedarik taslağı" value={number(totals.draft)} icon={ClipboardCheck} caption="Henüz teyitli geliş değil" />
      <StatCard featured={totals.late ? "warning" : true} label="Teyitli açık sipariş" value={number(totals.open)} icon={Truck} caption={`${number(totals.late)} siparişte geciken kalem`} />
      <StatCard label="Teslim alınan adet" value={number(totals.received)} icon={PackageCheck} caption="Hareket kaydı · stok sayımından ayrı" />
      <StatCard label="Açık kalem maliyeti" value={amount(totals.openCost)} icon={Wallet} caption="Kayıtlı birim maliyet · banka borcu değildir" />
    </div>
    <section className="panel studio-table supply-board" aria-busy={!!busy}>
      <SectionTitle title="Sipariş ve teslim görünümü" caption={`${dateLabel(today, true)} · Son teyitli vadesi geçmiş açık kalemler gecikmiş sayılır.`}>{tools}</SectionTitle>
      <div className="studio-table-tools">
        <div className="segmented" aria-label="Tedarik görünümü"><button type="button" aria-pressed={tab === "orders"} onClick={() => setTab("orders")}>Siparişler</button><button type="button" aria-pressed={tab === "vendors"} onClick={() => setTab("vendors")}>Tedarikçi karnesi</button></div>
        {tab === "orders" && <><label className="field-label"><span>Durum</span><select className="ledger-select" value={filter} aria-label="Sipariş durumu" onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">Tümü</option><option value="open">Teyitli açık</option><option value="late">Yalnız gecikenler</option>{purchaseStatuses.map((state) => <option key={state} value={state}>{purchaseStates[state][0]}</option>)}</select></label>
          <label className="field-label"><span>Ara</span><input type="search" aria-label="Tedarikçi veya sipariş ara" placeholder="Tedarikçi veya alım no" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} /></label></>}
      </div>
      {tab === "orders" ? !items.count ? <EmptyState title="Bu görünümde satın alma yok" text="Bir fonlanan plan seçerek taslak oluşturun veya filtreyi değiştirin." icon={Truck} /> : <>
        <div className="table-scroll supply-order-table" role="region" aria-label="Satın alma kayıtları" tabIndex={0}>
          <table role="table">
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Sipariş / Tedarikçi</th><th scope="col" role="columnheader">Durum</th><th scope="col" role="columnheader">İlk açık vade</th><th scope="col" role="columnheader" className="table-right">Teslim / Plan</th><th scope="col" role="columnheader" className="table-right">Açık maliyet</th></tr></thead>
            <tbody role="rowgroup">{items.items.map((o) => <tr role="row" key={o.id}>
              <td role="cell"><button type="button" className="product-link order-row-link" aria-label={`${o.ref} siparişini aç`} onClick={() => onOpen(o.id)}>
                <span className="slim-identity"><strong>{o.ref}</strong><small>{o.supplier}</small></span><ChevronRight size={16} aria-hidden="true" />
              </button></td>
              <td role="cell"><OrderBadge status={o.state} />{o.overdue > 0 && <span className="order-late-text">{number(o.overdue)} geciken</span>}</td>
              <td role="cell"><span className="order-mobile-label" aria-hidden="true">İlk açık vade</span>{o.nextEta ? dateLabel(o.nextEta, true) : "—"}</td>
              <td role="cell" className="table-right"><span className="order-mobile-label" aria-hidden="true">Teslim / Plan</span>{number(o.received)} / {number(o.units)}</td>
              <td role="cell" className="table-right"><span className="order-mobile-label" aria-hidden="true">Açık maliyet</span>{o.remaining ? amount(o.openCost) : "—"}</td>
            </tr>)}</tbody>
          </table>
        </div><Pages label="Satın alma" result={items} onPage={onPage} busy={busy} /></> : vendors.length ? <>
          <div className="table-scroll pin-first" role="region" aria-label="Tedarikçi karnesi" tabIndex={0}><table><thead><tr><th>Tedarikçi</th><th className="table-right">Teyitli sipariş</th><th className="table-right">İlk vadede / Alınan adet</th><th className="table-right">Teyitli açık</th><th className="table-right">Geciken açık</th><th className="table-right">İptal</th></tr></thead><tbody>{vendors.map((v) => <tr key={v.code}><td><span className="slim-identity"><strong>{v.name}</strong><small>{v.code}</small></span></td><td className="table-right">{v.confirmed}</td><td className="table-right">{v.received ? `${number(v.onTime)} / ${number(v.received)}` : "—"}</td><td className="table-right">{number(v.open)}</td><td className={`table-right ${v.overdue ? "negative-text" : ""}`}>{number(v.overdue)}</td><td className="table-right">{number(v.cancelled)}</td></tr>)}</tbody></table></div>
          <p className="ledger-table-note">Zamanında = teslim günü ilk teyitli vadeyi geçmedi. Vade değişiklikleri ilk sözü silmez. Eksik/iptal adetler teslimat paydasına girmez; oran yerine örneklem adedi gösterilir.</p></> : <EmptyState title="Henüz tedarikçi karnesi yok" text="Karnede yalnızca belgeli teyidi olan siparişler kullanılır." icon={CheckCircle2} />}
      </section>
  </>;
}

function DraftComposer({ source, client, onDone }: { source: DraftOption; client: WorkspaceClient; onDone: (p: PurchaseDetail) => void }) {
  const [picked, setPicked] = useState<string[]>([]), [show, setShow] = useState(false);
  const [supplier, setSupplier] = useState(""), [code, setCode] = useState(""), [note, setNote] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const task = useRef<AbortController | null>(null), retry = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  const allowed = source.lines.filter(({ sku }) => !source.unavailable.includes(sku));
  const chosen = allowed.filter(({ sku }) => picked.includes(sku));
  const cost = chosen.reduce((n, r) => n + r.units * r.unitCost, 0);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (task.current || !chosen.length) return;
    const input = { plan: source.plan, skus: chosen.map((r) => r.sku), supplierCode: code.trim(), supplier, note };
    const key = JSON.stringify(input);
    if (!retry.current || retry.current.key !== key) retry.current = { key, id: crypto.randomUUID() };
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    try {
      const value: { order: PurchaseDetail } = await (await client("purchases", { signal: controller.signal, body: { action: "draft", requestId: retry.current.id, ...input } })).json();
      if (!controller.signal.aborted) { setShow(false); setPicked([]); onDone(value.order); }
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Taslak yazılamadı."); }
    finally { task.current = null; if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className="panel studio-form supply-composer">
    <SectionTitle title="Fonlanan plandan taslak" caption={`${dateLabel(source.cut, true)} kesimi · ${allowed.length} seçilebilir SKU · ${source.unavailable.length} çekinceyle kapalı`}>
      <button type="button" className="button button-neutral" aria-expanded={show} disabled={!allowed.length || busy} onClick={() => setShow((old) => !old)}><FilePlus2 size={16} /> {show ? "Taslak formunu kapat" : "Kalemleri seç"}</button>
    </SectionTitle>
    {!allowed.length && <p className="ledger-table-note">Fonlanan kalemler zaten bir alıma bağlı ya da teslim sonrasında yeni stok sayımı gerekli.</p>}
    {show && <form className="supply-draft" onSubmit={submit}>
      <fieldset><legend>Fonlanan kalemler</legend><div className="supply-line-picks">{source.lines.map((row) => {
        const blocked = source.unavailable.includes(row.sku), active = chosen.some(({ sku }) => sku === row.sku);
        return <label key={row.sku} className="supply-line-pick"><input type="checkbox" aria-label={`${row.sku} fonlanan kalemi`} checked={active} disabled={busy || blocked || (chosen.length >= maxPurchaseLines && !active)} onChange={(e) => setPicked((old) => e.target.checked ? [...old, row.sku] : old.filter((sku) => sku !== row.sku))} />
          <span><strong>{row.sku} · {row.product}</strong><small>{blocked ? "Açık alım veya yeni sayım gerekli" : `${number(row.units)} adet · ${amount(row.units * row.unitCost)}`}</small></span></label>;
      })}</div></fieldset>
      <div className="order-fields"><label className="field-label"><span>Tedarikçi kodu</span><input aria-label="Tedarikçi kodu" required disabled={busy} maxLength={40} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Örn. KUZEY" /></label>
        <label className="field-label"><span>Tedarikçi adı</span><input aria-label="Tedarikçi adı" required disabled={busy} minLength={2} maxLength={80} value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label></div>
      <label className="field-label"><span>Taslak notu</span><textarea aria-label="Taslak notu" required disabled={busy} minLength={4} maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {error && <LedgerErrorNote>{error}</LedgerErrorNote>}
      <div className="supply-compose-foot"><span>{chosen.length} SKU · <strong>{amount(cost)}</strong> · Tedarikçiye gönderilmez.</span><button type="submit" className="button button-primary" disabled={busy || !chosen.length}>{busy ? "Kaydediliyor…" : "Taslağı oluştur"}<ArrowRight size={15} /></button></div>
    </form>}
  </section>;
}

function DemoBoard() {
  const [date, setDate] = useState(purchaseSampleDay), [cut, setCut] = useState(purchaseSampleDay);
  const [filter, setFilter] = useState<Filter>("all"), [q, setQ] = useState(""), [page, setPage] = useState(1), [open, setOpen] = useState<string | null>(null);
  const orders = useMemo(() => samplePositions(cut), [cut]);
  const selected = orders.find(({ seed }) => seed.id === open);
  const story = orders[0];
  const { units, received, cancelled, remaining } = story.totals;
  return <>
    <DeskBanner tone="purchases" label="SİPARİŞTEN TESLİMATA" icon={Truck} title={story.confirmation ? `${number(units)} adet teyit · ${number(received)} teslim · ${number(remaining)} açık` : `${number(units)} adetlik taslak henüz teyit edilmedi`}
      text={`Kuzey Ambalaj · SKU-101. ${cancelled > 0 ? `${number(cancelled)} adet iptal edildi. İlk teslim sözü geçmişte saklanır.` : "Teyitli açık adet, teslim edilmiş stok değildir."}`} />
    <section className="panel studio-form"><SectionTitle title="Örnek kesim" caption="Kesimi ilerletip teslim, vade değişikliği ve iptalin açık adedi nasıl etkilediğini görün." />
      <form className="studio-settings-row supply-cut" onSubmit={(e) => { e.preventDefault(); if (isLedgerDate(date)) { setCut(date); setPage(1); } }}><label className="field-label"><span>Örnek kesim günü</span><input aria-label="Örnek kesim günü" required type="date" min="2026-11-18" max="2027-01-15" value={date} onChange={(e) => setDate(e.target.value)} /></label><button type="submit" className="button button-primary">Kesimi uygula</button><div className="supply-cut-chips" aria-label="Örnek kesim kısayolları">{[["2026-11-19", "İlk teyit"], [purchaseSampleDay, "Kısmi teslim"], ["2026-11-28", "Yeni vade ve iptal"]].map(([day, label]) => <button key={day} type="button" className="button button-neutral button-compact" aria-pressed={day === cut} onClick={() => { setDate(day); setCut(day); setPage(1); }}>{label}</button>)}</div></form>
    </section>
    <Board data={{ ...purchaseBoard(orders, cut, filter, page, q), today: cut }} filter={filter} q={q} setFilter={(v) => { setFilter(v); setPage(1); }} setQ={(v) => { setQ(v); setPage(1); }} onPage={setPage} onOpen={setOpen} />
    {selected && <PurchaseDrawer detail={selected} today={cut} client={null} pinned={false} onClose={() => setOpen(null)} onSelect={() => {}} onDone={() => {}} />}
  </>;
}

function PrivateBoard({ client, workspace, plan, initial, focusSku }: { client: WorkspaceClient; workspace: string; plan: string | null; initial: Chosen | null; focusSku?: string }) {
  const [target, setTarget] = useState<Chosen | null>(initial), [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<Filter>("all"), [q, setQ] = useState(""), [page, setPage] = useState(1);
  const [view, setView] = useState<PurchaseView | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(true);
  const [exporting, setExporting] = useState(false), task = useRef<AbortController | null>(null);
  const { setToast } = useWorkspace();
  const reload = () => setRefresh((n) => n + 1);
  useEffect(() => {
    const controller = new AbortController(); setError(""); setBusy(true);
    const params = new URLSearchParams({ filter, page: String(page), q });
    if (plan) params.set("plan", plan);
    if (target) { params.set("order", target.id); if (target.revision !== null) params.set("revision", String(target.revision)); }
    client(`purchases?${params}`, { signal: controller.signal }).then((r) => r.json()).then((data: PurchaseView) => { if (!controller.signal.aborted) setView(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [client, target, filter, q, plan, refresh, page]);
  useEffect(() => () => task.current?.abort(), []);
  const planner = `/stok-planlayici?${new URLSearchParams({ workspace, incoming: "register" })}`;
  const feedReady = !!view?.inventory && view.inventory.date <= view.today && view.inventory.skuCount <= maxPlanSkus;
  const p = view?.selected;
  const selected = p && target && p.seed.id === target.id && (target.revision ?? p.head) === p.revision ? p : null;
  function updated(order: PurchaseDetail) {
    setTarget({ id: order.seed.id, revision: null }); setView((v) => v ? { ...v, selected: order } : v); reload(); setToast("Tedarik kaydı güncellendi.");
  }
  async function exportStockFeed() {
    if (!view?.inventory || task.current) return;
    const controller = new AbortController(); setExporting(true); task.current = controller;
    try {
      const file = await client(`purchases/export?${new URLSearchParams({ report: "incoming", inventory: view.inventory.revision })}`, { signal: controller.signal });
      const body = await file.blob();
      if (!controller.signal.aborted) {
        downloadBlob(`meridian-acik-alim-${view.inventory.date}.csv`, body);
        const count = Number(file.headers.get("x-meridian-excluded-sku-lines") ?? 0);
        setToast(count > 0 ? `Aktif stok kesiminde olmayan ${count} SKU kalemi CSV’ye alınmadı.` : "Stok kesimine bağlı açık gelişler indirildi.");
      }
    } catch (e) { if (!controller.signal.aborted) setToast(e instanceof Error ? e.message : "Açık geliş indirilemedi."); }
    finally { task.current = null; if (!controller.signal.aborted) setExporting(false); }
  }
  return <>
    {error && <div className="ledger-load-error"><LedgerErrorNote>{error}</LedgerErrorNote><button type="button" className="button button-neutral" onClick={reload}><RefreshCw size={14} /> Tekrar dene</button><TextLink href="/tedarik-defteri">Deftere dön</TextLink></div>}
    {!view && busy && <div className="panel ledger-loading" role="status">Satın alma kayıtları okunuyor…</div>}
    {view && <>
      {view.draft ? <DraftComposer key={view.draft.plan} source={view.draft} client={client} onDone={updated} /> : <div className="panel studio-focus"><span>{view.stalePlan ? "Planın stok kesimi veya tedarik dayanağı değişti. Taslak için yeni plan kaydedin." : "Taslak için etkin stok kesiminde fonlanan plan gerekli."}</span><TextLink href={planner}>Stok planlayıcıyı aç</TextLink></div>}
      <Board data={view} filter={filter} q={q} setFilter={(v) => { setFilter(v); setPage(1); }} setQ={(v) => { setQ(v); setPage(1); }} onPage={setPage} onOpen={(id) => setTarget({ id, revision: null })} busy={busy} tools={<div className="studio-action-group"><button type="button" className="button button-neutral button-compact" onClick={reload} disabled={busy}><RefreshCw size={14} /> Defteri yenile</button>
        {feedReady && <button type="button" className="button button-neutral button-compact" disabled={exporting || busy} onClick={() => void exportStockFeed()}><Download size={14} /> Açık geliş CSV</button>}</div>} />
      <div className="panel studio-focus"><span>{feedReady && view.inventory ? `Açık gelişler ${dateLabel(view.inventory.date, true)} stok kesimine göre hesaplanır. Teslimi stok sayımına ayrıca yansıtın.` : `Açık geliş aktarımı için bugünden ileri olmayan, en çok ${maxPlanSkus} SKU’lu etkin stok kesimi gerekir.`}</span>{feedReady && <TextLink href={planner}>Bu kesimdeki gelişleri planla</TextLink>}</div>
    </>}
    {selected && view && target && <PurchaseDrawer key={`${selected.seed.id}:${selected.revision}`} detail={selected} client={client} workspace={workspace} today={view.today} inventory={view.inventory?.revision} focusSku={target.id === initial?.id ? focusSku : undefined} pinned={target.revision !== null} onDone={updated} onClose={() => setTarget(null)} onSelect={(revision) => {
      if (revision === target.revision) reload(); else setTarget({ id: selected.seed.id, revision });
    }} />}
  </>;
}

export function PurchaseWorkbench() {
  const query = useSearchParams(), { snapshot, signupAllowed, invalidateWorkspace } = useWorkspace();
  const workspace = snapshot?.workspace.id, bound = query.get("workspace"), order = query.get("order"), plan = query.get("plan"), v = query.get("revision"), sku = query.get("sku");
  const unavailable = (!!bound && bound !== workspace) || (!!(order || plan) && !workspace);
  const client = useMemo(() => workspace ? scopedClient(workspace, invalidateWorkspace) : null, [workspace, invalidateWorkspace]);
  return <div className="page-flow studio-page supply-page"><PageHeading eyebrow="SATIN ALMA VE TESLİM" title="Tedarik defteri" subtitle="Fonlanan kalemi belgeli siparişe dönüştür; teslimi, iptali ve kalan açık adedi ayrı izle."><TextLink href="/stok-planlayici">Stok planlayıcı</TextLink><TextLink href="/operasyon-merkezi">Operasyon merkezi</TextLink></PageHeading>
    {!snapshot && signupAllowed === null ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div>
      : unavailable ? <section className="panel"><EmptyState title="Bu tedarik dayanağı özel çalışma alanına bağlı" text="Siparişi oluşturan alanda oturum aç. Örnek defter özel sürümün yerine gösterilmez." icon={LockKeyhole} link={{ href: "/calisma-alani", label: "Hesap ve oturum" }} /></section>
      : client && workspace && (bound || order || plan || query.get("demo") !== "1") ? <PrivateBoard key={`${workspace}:${query.toString()}`} client={client} workspace={workspace} plan={plan} initial={order ? { id: order, revision: v === null ? null : /^\d{1,3}$/.test(v) ? Number(v) : -1 } : null} focusSku={sku && purchaseSkuPattern.test(sku) ? sku : undefined} />
      : <DemoBoard />}
  </div>;
}
