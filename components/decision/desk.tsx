"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, BookOpenCheck, CalendarDays, ChartNoAxesCombined, ChevronDown, Download, Fingerprint, LockKeyhole, PackageSearch, Search } from "lucide-react";
import { addDays, channels, dateLabel, number, percent, type ChannelFilter } from "@/lib/commerce";
import { averageSoldPrice, type DecisionView, type SkuBridge } from "@/lib/decision/bridge";
import { bridgeCsv, decisionFilename, type PriceContext } from "@/lib/decision/exports";
import { decisionHref, decisionMode, exampleDecisionHref, firstLedgerDay, lastLedgerDay, skuEvidenceHref, type DecisionBoundary, type SkuAnchor } from "@/lib/decision/location";
import { trialHref } from "@/lib/trials/location";
import { auditHref } from "@/lib/ledger/audit-query";
import type { LedgerScope } from "@/lib/ledger/contracts";
import type { LedgerRange } from "@/lib/ledger/model";
import type { ProfitSku } from "@/lib/ledger/profit";
import { DeskBanner } from "../desk-banner";
import { MarketBasisLink } from "../expansion/basis-link";
import { amount, LedgerErrorNote, Pages, signed } from "../ledger/common";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";
import { PricingDesk } from "./pricing";

const range = (from: string, to: string) => `${dateLabel(from, true)} – ${dateLabel(to, true)}`;
const boundaryOf = (workspace?: string): DecisionBoundary => workspace ? { workspace } : { demo: true };
const why = {
  date_boundary: "Önceki eşit dönem, defterin desteklediği tarihler dışında.",
  no_movement: "İki dönemin birinde kayıt yok. Kayıtsız dönem sıfır sayılmadı.",
  missing_cost: "Etkilenen satış kalemlerinde ürün maliyeti eksik. Parçalı sonuçlar gösterilir, kâr farkı çıkarılmaz.",
};

function DecisionScope({ data, boundary }: { data: DecisionView; boundary: DecisionBoundary }) {
  const { scope, focus } = data;
  const router = useRouter();
  const [from, setFrom] = useState(scope.from), [to, setTo] = useState(scope.to), [version, setVersion] = useState(String(scope.version)), [channel, setChannel] = useState(scope.channel);
  const limitedFocus = channel === "all" || channel === focus?.channel ? focus : null;
  function apply(event: FormEvent) {
    event.preventDefault();
    router.push(decisionHref({ ...boundary, scope: { from, to, version: Number(version), channel }, focus: limitedFocus, q: data.q }), { scroll: false });
  }
  function useDays(days: number) {
    const start = addDays(scope.to, 1 - days);
    router.push(decisionHref({ ...boundary, scope: { ...scope, from: start < firstLedgerDay ? firstLedgerDay : start }, focus, q: data.q }), { scroll: false });
  }
  return <section className="panel decision-scope" aria-label="Ürün kıyasının kapsamı">
    <div className="decision-scope-head"><BookOpenCheck size={21} /><div><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong><small>{range(scope.from, scope.to)} · {number(data.days)} gün · {data.rules}</small></div>
      <div className="decision-links">{!data.pinned && <TextLink href={decisionHref({ ...boundary, scope, focus, q: data.q })}>Kesimi sabitle</TextLink>}{scope.version < data.head && <TextLink href={decisionHref(boundary)}>Güncel defteri aç (v{data.head})</TextLink>}<TextLink href={auditHref({ ...boundary, scope })}>Bu kesimde denetim</TextLink></div></div>
    <details open={data.selected ? undefined : true} className="decision-disclosure"><summary>Kapsamı değiştir <ChevronDown size={15} /></summary>
      <form className="decision-filter" aria-label="Ürün kıyas dönemi" onSubmit={apply}>
        <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" required value={from} min={firstLedgerDay} max={to || lastLedgerDay} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field-label"><span>Kesim (dahil)</span><input className="ledger-select" type="date" required value={to} min={from || firstLedgerDay} max={lastLedgerDay} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field-label"><span>Kanal</span><select className="ledger-select" aria-label="Kanal" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((k) => <option key={k}>{k}</option>)}</select></label>
        <label className="field-label"><span>Defter sürümü</span><input className="ledger-select" type="number" min={1} max={data.head} step={1} required value={version} onChange={(e) => setVersion(e.target.value)} /></label>
        <button className="button button-neutral" type="submit">Kapsamı uygula</button>
      </form>
      <div className="decision-shortcuts"><span>Seçili kesimle bitir:</span>{[7, 14, 30].map((days) => <button type="button" key={days} className="button button-neutral button-compact" onClick={() => useDays(days)}>{days} gün</button>)}</div>
    </details>
  </section>;
}

function ChooseProduct({ data, boundary }: { data: DecisionView; boundary: DecisionBoundary }) {
  const [text, setText] = useState(data.q);
  const router = useRouter();
  const { products, scope, focus } = data;
  const go = ({ q = data.q, page }: { q?: string; page?: number }) => router.push(decisionHref({ ...boundary, scope, q, page, focus }), { scroll: false });
  return <section className="panel decision-picker" aria-label="Ürün seçimi"><details className="decision-disclosure" open={!data.selected || data.q ? true : undefined}>
    <summary><PackageSearch size={18} /><span>{data.selected ? "Başka ürün seç" : "Kıyaslanacak ürünü seç"} <small>· {number(data.available)} SKU / kanal</small></span><ChevronDown size={15} /></summary>
    <form className="decision-search" aria-label="Kıyas ürünü ara" onSubmit={(event) => { event.preventDefault(); go({ q: text.trim() }); }}>
      <label className="field-label"><span>Ürün adı veya SKU</span><input type="search" className="ledger-select" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} placeholder="Örn. Kamp Termosu" /></label>
      <button className="button button-neutral" type="submit"><Search size={15} /> Ara</button>{data.q && <button className="text-link" type="button" onClick={() => go({ q: "" })}>Aramayı temizle</button>}
    </form>
    {products.count > 0 ? <ul className="decision-pick-list">{products.items.map((row) => {
      const current = focus?.sku === row.sku && focus.channel === row.channel;
      return <li key={`${row.channel}:${row.sku}`}><Link className="decision-pick-card" prefetch={false} aria-current={current ? "true" : undefined}
        aria-label={`${row.sku} · ${row.channel} ürünü kıyasla`} href={decisionHref({ ...boundary, scope, focus: row, q: data.q, page: products.page })}>
        <span><strong>{row.product}</strong><small>{row.sku} · {row.channel}</small></span><span><small>Önceki → bu dönem</small><strong>{amount(row.previous)} → {amount(row.current)}</strong>{row.missingCost && <small className="price-notice">Eksik maliyet</small>}</span><ArrowRight size={16} /></Link></li>;
      })}</ul> : <EmptyState icon={PackageSearch} title={data.available ? "Aramaya uyan ürün yok" : "Bu iki dönemde ürün hareketi yok"} text="Tarihleri, kanalı veya arama sözcüğünü değiştirin." />}
    <Pages result={products} label="Kıyas ürünü" onPage={(page) => go({ page })} />
  </details></section>;
}

function PeriodFact({ title, dates, result, scope, boundary, focus }: { title: string; dates: LedgerRange | null; result: ProfitSku | null; scope: LedgerScope; boundary: DecisionBoundary; focus: SkuAnchor }) {
  const average = averageSoldPrice(result);
  return <section className="panel decision-period" aria-label={title}>
    <div className="decision-period-head"><span className="decision-period-icon"><CalendarDays size={17} /></span><div><h3>{title}</h3><small>{dates ? range(dates.from, dates.to) : "Geçerli eşit dönem yok"}</small></div></div>
    <p className="decision-real-number"><small>{result && result.missingCostLines ? "Parçalı kayıtlı sonuç" : "Kayıtlı sonuç"}</small><strong className={(result?.result ?? 0) < 0 ? "negative-text" : ""}>{amount(result?.result ?? null)}</strong></p>
    <dl className="detail-list"><div><dt>Satılan / iade edilen net adet</dt><dd>{result ? `${number(result.soldUnits)} / ${number(result.returnedUnits)}` : "—"}</dd></div>
      <div><dt>İndirim sonrası ortalama fiyat</dt><dd>{amount(average)}</dd></div><div><dt>Maliyet kayıtlı / etkilenen kalem</dt><dd>{result ? `${number(result.costedLines)} / ${number(result.costedLines + result.missingCostLines)}` : "—"}</dd></div>
      <div><dt>Kayıtlı marj</dt><dd>{result?.margin == null ? "—" : percent(result.margin)}</dd></div></dl>
    {dates && result ? <TextLink href={skuEvidenceHref({ ...scope, ...dates }, boundary, focus)}>{title} dayanağını aç</TextLink> : <span className="decision-missing">Kaynak hareket yok</span>}
  </section>;
}

function Bridge({ data, sku, boundary }: { data: DecisionView; sku: SkuBridge; boundary: DecisionBoundary }) {
  const { scope, first } = data;
  const context: PriceContext = { scope, boundary, focus: { sku: sku.sku, channel: sku.channel } };
  function save() {
    const csv = bridgeCsv(scope, first, boundary, sku);
    downloadBlob(decisionFilename("donem-kiyasi", context, "csv"), new Blob([csv], { type: "text/csv;charset=utf-8" }));
  }
  return <>
    <section className="decision-hero" aria-label="Ürün ve kayıtlı fark"><div className="decision-hero-copy"><span className="decision-kicker"><ChartNoAxesCombined size={16} /> GERÇEKLEŞEN · DEFTER v{scope.version}</span>
      <h2>{sku.product}</h2><p>{sku.sku} · {sku.channel} · Bitişik iki işlem dönemi</p>
      <a className="text-link decision-jump" href="#fiyat-studyosu">Fiyat planlarını dene <ArrowDown size={15} /></a></div>
      <div className="decision-delta"><small>Kayıtlı sonuç farkı · bu dönem − önceki</small><strong>{signed(sku.delta)}</strong>
        <span>{sku.blocked ? why[sku.blocked] : sku.driver ? `En büyük hareket: ${sku.driver.label} (${signed(sku.driver.delta)})` : "Karşılaştırılan bileşenler değişmedi."}</span></div></section>
    <div className="decision-periods"><PeriodFact title="Önceki dönem" dates={first} result={sku.previous} scope={scope} boundary={boundary} focus={sku} />
      <PeriodFact title="Bu dönem" dates={scope} result={sku.current} scope={scope} boundary={boundary} focus={sku} /></div>
    <section className="panel decision-bridge"><SectionTitle title="Kâr farkının bileşenleri" caption="Tutarlar kâra imzalı etkidir. Farkların toplamı, iki kayıtlı sonucun farkını verir.">
      <button type="button" className="button button-neutral button-compact" onClick={save}><Download size={15} /> Dönem kıyası CSV</button></SectionTitle>
      <div className="table-scroll pin-first" role="region" aria-label="Kâr köprüsü tablosu" tabIndex={0}><table><thead><tr><th scope="col">Kalem</th><th scope="col" className="table-right">Önceki</th><th scope="col" className="table-right">Bu dönem</th><th scope="col" className="table-right">Kâr farkına etkisi</th></tr></thead>
        <tbody>{sku.rows.map((row) => <tr key={row.key} className={sku.driver?.key === row.key ? "decision-driver" : ""}><th scope="row">{row.label}</th><td className="table-right">{signed(row.before)}</td><td className="table-right">{signed(row.after)}</td><td className={`table-right ${row.delta === null || row.delta === 0 ? "" : row.delta < 0 ? "negative-text" : "decision-positive"}`}>{signed(row.delta)}</td></tr>)}</tbody>
        <tfoot><tr><th scope="row">Kayıtlı sonuç</th><td className="table-right">{amount(sku.previous?.result ?? null)}</td><td className="table-right">{amount(sku.current?.result ?? null)}</td><td className={`table-right${(sku.delta ?? 0) < 0 ? " negative-text" : ""}`}>{signed(sku.delta)}</td></tr></tfoot></table></div>
      <p className="ledger-table-note">Sipariş kohortu veya neden analizi değildir. Eski satış iadesi kendi işlem günündedir; bu dönemde satış olmasa da gider/iade olabilir. Ortalama satış fiyatı iadeler öncesidir, liste fiyatı değildir. Ürüne atanmayan gider, banka ve rezerv/mahsup burada yoktur. Kaydedilmemiş diğer giderler ve iadeler bilinmez.</p>
    </section>
    <section className="panel decision-period" aria-label="Pazar açılımı bağlantısı">
      <div className="decision-period-head"><span className="decision-period-icon"><PackageSearch size={17} /></span><div><h3>Bu ürünü başka pazarlarda karşılaştırın</h3><small>Bu dönemin SKU ve kanal bazındaki satış maliyeti okunur. Dönem kârı yeni pazara taşınmaz.</small></div></div>
      <MarketBasisLink origin="decision" scope={scope} focus={sku} boundary={boundary} />
    </section>
    <PricingDesk product={sku.product} context={context} observedUnitPrice={averageSoldPrice(sku.current)} hasBasis={sku.current?.result != null} />
  </>;
}

function DecisionContent({ data, workspace }: { data: DecisionView; workspace?: string }) {
  const boundary = boundaryOf(workspace);
  if (data.scope.version === 0) return <section className="panel"><EmptyState icon={BookOpenCheck} title="Finans defterinden başlayın" text="Özel alanda henüz satış veya gider kaydı yok. Eski satış CSV’si bu deftere birleştirilmez." link={{ href: "/finans-defteri", label: "Finans defterini aç" }} /></section>;
  return <><DecisionScope data={data} boundary={boundary} /><ChooseProduct data={data} boundary={boundary} />
    {data.selected ? <Bridge data={data} sku={data.selected} boundary={boundary} /> : data.focus && <section className="panel"><EmptyState icon={PackageSearch} title="Seçili SKU iki dönemde de bulunamadı" text="Bu sürümde doğru ürün ve kanalın kaydını seçin. Başka ürünün tutarı gösterilmedi." /></section>}</>;
}

function DecisionReader({ workspace, search }: { workspace?: string; search: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [state, setState] = useState<{ data?: DecisionView; error?: string }>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController(), params = new URLSearchParams(search);
    params.delete("demo"); params.delete("workspace");
    const work: Promise<DecisionView> = workspace ? scopedClient(workspace, invalidateWorkspace)(`ledger/sku-decisions?${params}`, { signal: controller.signal }).then((response) => response.json())
      : import("@/lib/decision/sample").then(({ readExampleDecision }) => readExampleDecision(params));
    work.then((data) => { if (!controller.signal.aborted) setState({ data }); }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ error: error instanceof Error ? error.message : "Ürün kıyası hazırlanamadı." });
    });
    return () => controller.abort();
  }, [search, workspace, invalidateWorkspace, retry]);
  if (state.error) return <div className="panel decision-error"><LedgerErrorNote>{state.error}</LedgerErrorNote><TextLink href={decisionHref(boundaryOf(workspace))}>Ürün masasına dön</TextLink>
    <button type="button" className="button button-neutral button-compact" onClick={() => { setState({}); setRetry((n) => n + 1); }}>Tekrar dene</button></div>;
  return state.data ? <DecisionContent data={state.data} workspace={workspace} /> : <div className="panel ledger-loading" role="status">Ürün dönemleri okunuyor…</div>;
}

export function DecisionDesk() {
  const { snapshot, signupAllowed } = useWorkspace();
  const params = useSearchParams(), workspace = snapshot?.workspace.id;
  const mode = decisionMode(params, workspace, !!snapshot || signupAllowed !== null);
  return <div className="page-flow decision-page">
    <PageHeading eyebrow="FİNANS / ÜRÜN KARARI" title="Ürün karar masası" subtitle="Kârın hangi kalemden değiştiğini görün; yeni fiyatı uygulamadan önce iki planı sınayın.">
      <TextLink href={trialHref(mode === "private" ? { workspace } : mode === "demo" ? { demo: true } : {})}>Karar defteri</TextLink><TextLink href="/kar-denetimi">Kâr denetimi</TextLink>{mode === "private" && <TextLink href={exampleDecisionHref}>Örnek ürün</TextLink>}{mode === "demo" && workspace && <TextLink href="/urun-kararlari">Özel karar masasına dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "mismatch" || mode === "invalid" ?
      <section className="panel"><EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu ürün kesimi başka bir çalışma alanına bağlı" : "Geçerli bir ürün bağlantısı gerekli"}
        text="Bu bağlantının yanlış kapsamına başka kayıt veya örnek veri yerleştirilmedi." link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: "/urun-kararlari", label: "Ürün masasına dön" }} /></section> : <>
      {mode === "demo" && <DeskBanner tone="finance" title="Örnek ürün kıyası" label="SENTETİK DEFTER" icon={Fingerprint} showLink={!workspace} text="Gerçekleşen görünüm sentetik defterden; fiyat planları ayrıca örnek varsayımlardan gelir." />}
      <DecisionReader key={`${mode}:${workspace ?? ""}:${params}`} search={params.toString()} workspace={mode === "private" ? workspace : undefined} />
    </>}
  </div>;
}
