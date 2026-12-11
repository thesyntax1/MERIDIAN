"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, BookOpenCheck, Fingerprint, LockKeyhole, PackageSearch, ReceiptText, RefreshCw } from "lucide-react";
import { channels, dateLabel, number, percent, type ChannelFilter } from "@/lib/commerce";
import { periodDays } from "@/lib/decision/location";
import { growthDays, growthHref } from "@/lib/growth/query";
import { ledgerHref, orderHref, orderMode } from "@/lib/ledger/order-links";
import { affectsProfit, chargeCategories, chargeLabels, keyOf } from "@/lib/ledger/model";
import type { OrderList, OrderDetail } from "@/lib/ledger/orders";
import { ProfitRecord } from "./ledger/profit-record";
import { DeskBanner } from "./desk-banner";
import { amount, LedgerErrorNote, Pages, signed } from "./ledger/common";
import { EmptyState, PageHeading, SectionTitle, TextLink } from "./ui";
import { useWorkspace } from "./workspace";
import { scopedClient } from "./workspace-client";

type Boundary = { workspace?: string; demo?: boolean };

function SourceStrip({ data: { scope, rules }, extra }: { data: OrderList | OrderDetail; extra?: React.ReactNode }) {
  return <div className="panel order-scope" aria-label="Sipariş dayanağı"><BookOpenCheck size={20} />
    <span><strong>Defter v{scope.version} · {scope.channel === "all" ? "Tüm kanallar" : scope.channel}</strong><small>{dateLabel(scope.from, true)} – {dateLabel(scope.to, true)} · İşlem tarihi · {rules}</small></span>{extra}
  </div>;
}

function SearchOrders({ data, boundary }: { data: OrderList; boundary: Boundary }) {
  const router = useRouter();
  const [from, setFrom] = useState(data.scope.from), [to, setTo] = useState(data.scope.to), [channel, setChannel] = useState(data.scope.channel), [q, setQ] = useState(data.q);
  function search(event: FormEvent) {
    event.preventDefault();
    router.push(orderHref({ ...boundary, scope: { ...data.scope, from, to, channel }, q: q.trim() }), { scroll: false });
  }
  return <form className="order-filters" aria-label="Sipariş kapsamını filtrele" onSubmit={search}>
    <label className="field-label"><span>Sipariş kimliği</span><input className="ledger-select" type="search" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Örn. TY-61001" pattern="[A-Za-z0-9_.\-]{0,80}" /></label>
    <label className="field-label"><span>Başlangıç</span><input className="ledger-select" type="date" required value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
    <label className="field-label"><span>Kesim (dahil)</span><input className="ledger-select" type="date" required value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
    <label className="field-label"><span>Kanal</span><select className="ledger-select" value={channel} onChange={(e) => setChannel(e.target.value as ChannelFilter)}><option value="all">Tüm kanallar</option>{channels.map((name) => <option key={name}>{name}</option>)}</select></label>
    <button type="submit" className="button button-neutral">Uygula</button>
  </form>;
}

function Orders({ data, boundary }: { data: OrderList; boundary: Boundary }) {
  const router = useRouter();
  const { scope, orders, totals, q } = data;
  return <>
    <SourceStrip data={data} extra={<div className="order-scope-tools">
      {scope.version > 0 && <TextLink href={ledgerHref(scope, boundary)}>Dönem kâr köprüsü</TextLink>}
      <TextLink href={growthHref("baskets", boundary.workspace ? { workspace: boundary.workspace } : { demo: true }, { scope: boundary.workspace && periodDays(scope) <= growthDays ? scope : undefined })}>{boundary.workspace ? "Sepet birliktelikleri" : "Ayrı örnek sepetler"}</TextLink>
      {scope.version < data.head && <TextLink href={orderHref(boundary)}>Güncel defteri aç (v{data.head})</TextLink>}
    </div>} />
    <section className="panel orders-panel">
      <SectionTitle title="Sipariş hareketleri" caption="Bu dönemde satış, iade veya bağlı gider kaydı olan siparişler. Siparişin tüm ömrünü kapsamaz." />
      <SearchOrders data={data} boundary={boundary} />
      {orders.count ? <>
        <div className="table-scroll pin-first" role="region" aria-label="Sipariş sonuçları tablosu" tabIndex={0}>
          <table><thead><tr><th scope="col">Sipariş / Kanal</th><th scope="col">Son hareket</th><th className="table-right" scope="col">Net satış</th><th className="table-right" scope="col">Kayıtlı sonuç</th><th scope="col">Maliyet dayanağı</th></tr></thead>
            <tbody>{orders.items.map((item) => <tr key={`${item.channel}:${item.id}`}>
              <td><Link className="order-link" href={orderHref({ ...boundary, scope, order: item, q, page: orders.page })} prefetch={false}><strong>{item.id}</strong><small>{item.channel}</small></Link></td>
              <td>{dateLabel(item.lastMovement)}</td><td className="table-right">{amount(item.netSales)}</td>
              <td className={`table-right${(item.result ?? 0) < 0 ? " negative-text" : ""}`}><Link prefetch={false} href={orderHref({ ...boundary, scope, order: item, q, page: orders.page })} aria-label={`${item.id} · ${item.channel} sonuç dayanağı`} className="order-result-link">{amount(item.result)} <ArrowRight size={14} /></Link></td>
              <td><span className={`badge badge-${item.missingCostLines ? "amber" : "neutral"}`}>{item.missingCostLines ? `${number(item.missingCostLines)} kalem eksik` : `${number(item.costedLines)} kalem kayıtlı`}</span></td>
            </tr>)}</tbody>
          </table>
        </div>
        <Pages result={orders} label="Sipariş" onPage={(page) => router.push(orderHref({ ...boundary, scope, q, page }), { scroll: false })} />
      </> : <EmptyState title={scope.version === 0 ? "Önce finans defterine kayıt ekleyin" : "Kapsamda sipariş hareketi yok"} icon={PackageSearch}
        text={scope.version === 0 ? "Satış CSV özeti ayrı bir kaynaktır; burada yalnızca finans defterinin olayları kullanılır." : "Tarihi, kanalı veya sipariş kimliğini değiştirin. Eksik kayıt, sıfır kâr anlamına gelmez."}
        link={scope.version === 0 ? { href: "/finans-defteri", label: "Finans defterini aç" } : undefined} />}
    </section>
    {totals.periodResult !== null && <section className="panel order-rollup">
      <SectionTitle title="Defterle kontrol" caption="Tüm seçili kapsam; kimlik aramasından bağımsızdır." />
      <dl className="detail-list"><div><dt>Siparişlere bağlı kayıtlı sonuç</dt><dd>{amount(totals.assigned)}</dd></div><div><dt>Atanmamış gider etkisi</dt><dd>{signed(-totals.unassignedExpenses || 0)}</dd></div><div><dt>Defterdeki dönem sonucu</dt><dd>{amount(totals.periodResult)}</dd></div></dl>
      <p className="ledger-table-note">Satış kalemine bağlanmayan gider siparişlere paylaştırılmaz. Kayıtlı sonuç, doğrulanmış net kâr değildir.</p>
    </section>}
  </>;
}

function Explanation({ data, boundary, query }: { data: OrderDetail; boundary: Boundary; query: string }) {
  const router = useRouter();
  const { order, scope, records, batches } = data;
  const q = new URLSearchParams(query).get("q") ?? "";
  const page = Number(new URLSearchParams(query).get("page") ?? "1");
  const again = (patch: { recordPage?: number; batchPage?: number }) => router.push(orderHref({ ...boundary, scope, order, q, page, recordPage: records.page, batchPage: batches.page, ...patch }), { scroll: false });
  return <>
    <SourceStrip data={data} extra={<TextLink href={orderHref({ ...boundary, scope, q, page })}>Siparişlere dön</TextLink>} />
    <section className="panel order-explain" aria-label="Sipariş kâr açıklaması">
      <div className="order-explain-head"><div><span className="eyebrow"><span />EXPLAINABLE PROFIT</span><h2>{order.id}</h2><p>{order.channel} · {number(records.count)} hesap hareketi</p></div>
        <div className="order-explain-value"><small>Kayıtlı sipariş sonucu</small><strong className={(order.result ?? 0) < 0 ? "negative-text" : ""}>{amount(order.result)}</strong><span>{order.margin === null ? "Marj gösterilmiyor" : `Kayıtlı marj ${percent(order.margin)}`}</span></div>
      </div>
      <div className="order-bridge"><dl className="detail-list">
        <div><dt>Brüt satış</dt><dd>{amount(order.gross)}</dd></div><div><dt>Satıcı indirimi</dt><dd>{signed(-order.discounts || 0)}</dd></div><div><dt>İadelerin net etkisi</dt><dd>{signed(-order.refunds || 0)}</dd></div><div><dt>Net satış</dt><dd>{amount(order.netSales)}</dd></div>
      </dl><dl className="detail-list">
        {chargeCategories.filter(affectsProfit).map((category) => <div key={category}><dt>{chargeLabels[category]}</dt><dd>{signed(-order.charges[category] || 0)}</dd></div>)}
        <div><dt>Kayıtlı giderlerin net etkisi</dt><dd>{signed(-order.expenses || 0)}</dd></div>
      </dl></div>
      <div className="order-method">{order.missingCostLines > 0 && <span className="badge badge-amber">{number(order.missingCostLines)} kalemde maliyet kaydı yok</span>}
        <p>{number(order.costedLines)} / {number(order.costedLines + order.missingCostLines)} etkilenen satış kaleminde kesime kadar maliyet kaydı var. Bu kontrol diğer giderlerin tam olduğunu göstermez. Köprüdeki sıfır, bu dönemde kayıtlı net etkidir; kaynağı eksik gider ölçülmüş sayılmaz.</p>
        <p>Bu tutar doğrulanmış net kâr değildir. Rezerv, mahsup, ekstre ve banka hareketi hesaba girmez. Müşteri, iade nedeni ve gönderim bilgileri bu defterde yoktur.</p>
      </div>
    </section>
    <section className="panel order-evidence">
      <SectionTitle title="Hesabı oluşturan kayıtlar" caption="İşaretli etkilerin tamamı kayıtlı sonucu verir. Olayı açarak dosya ve bağlı satış kalemini inceleyin." />
      <div className="ledger-records">{records.items.map((entry) => <ProfitRecord key={keyOf(entry.row.event)} entry={entry} className="order-record" />)}</div>
      <Pages result={records} label="Sipariş kaydı" onPage={(recordPage) => again({ recordPage })} />
    </section>
    <section className="panel order-payouts">
      <SectionTitle title="Bağlı hakedişler" caption="Dönem içinde bu siparişe bağlanmış dağıtım ve ekstre kayıtları. Bir hakediş birden çok sipariş içerebilir; banka neti siparişe paylaştırılmaz." />
      {batches.count ? <><ul>{batches.items.map((b) => <li key={b.id}><TextLink href={ledgerHref(scope, boundary, { id: b.id, channel: order.channel })}>{b.id} · {dateLabel(b.date)}</TextLink></li>)}</ul><Pages result={batches} label="Bağlı hakediş" onPage={(batchPage) => again({ batchPage })} /></> :
        <EmptyState icon={ReceiptText} title="Kesimde bağlı hakediş yok" text="Tahsilat veya açık borç hakkında çıkarım yapılmaz." />}
    </section>
  </>;
}

function OrderReader({ workspace, search }: { workspace?: string; search: string }) {
  const { invalidateWorkspace } = useWorkspace();
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ data?: OrderList | OrderDetail; error?: string }>({});
  const boundary = workspace ? { workspace } : { demo: true };
  useEffect(() => {
    const controller = new AbortController(), params = new URLSearchParams(search);
    params.delete("demo"); params.delete("workspace");
    const task: Promise<OrderList | OrderDetail> = workspace
      ? scopedClient(workspace, invalidateWorkspace)(`ledger/orders?${params}`, { signal: controller.signal }).then((r) => r.json())
      : import("@/lib/ledger/order-sample").then(({ readExampleOrders }) => readExampleOrders(params));
    task.then((data) => { if (!controller.signal.aborted) setResult({ data }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setResult({ error: error instanceof Error ? error.message : "Sipariş hesabı okunamadı." }); });
    return () => controller.abort();
  }, [search, workspace, retry, invalidateWorkspace]);
  if (result.error) return <div className="panel order-error"><LedgerErrorNote>{result.error}</LedgerErrorNote><TextLink href={orderHref(boundary)}>Sipariş listesine dön</TextLink>
    <button type="button" className="button button-neutral button-compact" onClick={() => { setResult({}); setRetry((r) => r + 1); }}><RefreshCw size={15} /> Tekrar dene</button></div>;
  if (!result.data) return <div className="panel ledger-loading" role="status">Sipariş ve kaynak kayıtları okunuyor…</div>;
  return "order" in result.data ? <Explanation data={result.data} boundary={boundary} query={search} /> : <Orders data={result.data} boundary={boundary} />;
}

export function OrdersDesk() {
  const query = useSearchParams();
  const { snapshot, signupAllowed } = useWorkspace();
  const workspace = snapshot?.workspace.id;
  const mode = orderMode(query, workspace, !!snapshot || signupAllowed !== null);
  const isDetail = query.has("order");
  return <div className="page-flow order-page">
    <PageHeading eyebrow="ORDER INTELLIGENCE" title="Sipariş zekâsı" subtitle="Sipariş başına kayıtlı sonucu, iade ve giderleriyle kaynağına kadar inceleyin.">
      <TextLink href="/finans-defteri">Finans defteri</TextLink>{mode === "private" && !query.has("workspace") && <TextLink href="/siparis-zekasi?demo=1">Örnek siparişler</TextLink>}
      {mode === "demo" && workspace && <TextLink href="/siparis-zekasi">Özel siparişlere dön</TextLink>}
    </PageHeading>
    {mode === "loading" ? <div className="panel ledger-loading" role="status">Çalışma alanı kontrol ediliyor…</div> : mode === "invalid" || mode === "mismatch" ?
      <section className="panel"><EmptyState icon={LockKeyhole} title={mode === "mismatch" ? "Bu sipariş başka bir çalışma alanına bağlı" : "Geçerli bir sipariş bağlantısı gerekli"}
        text={mode === "mismatch" ? "Kaydın ait olduğu alanda oturum açın. Örnek veya başka bir alanın kayıtları burada görünmez." : "Sürümüne bağlı sipariş bağlantısını listeden veya finans defterinden tekrar açın."}
        link={mode === "mismatch" ? { href: "/calisma-alani", label: "Hesap ve oturum" } : { href: "/siparis-zekasi", label: "Siparişlere dön" }} /></section> : <>
      {mode === "demo" && !isDetail && <DeskBanner tone="finance" label="SALT OKUNUR" title="Örnek sipariş hesabı" icon={Fingerprint} showLink={!workspace}
        text="Finans defteriyle aynı sentetik olaylar, aynı hesap ve aynı kaynak kesimi. Bu kayıtlar özel alana aktarılmaz." />}
      {mode === "demo" && isDetail && <span className="order-demo-label badge badge-neutral">Örnek defter · salt okunur</span>}
      <OrderReader key={`${mode}:${workspace ?? ""}:${query}`} workspace={mode === "private" ? workspace : undefined} search={query.toString()} />
    </>}
  </div>;
}
