"use client";

import { useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, BadgeCheck, CircleAlert, ClipboardList, Compass, Copy, CircleDollarSign, Globe2, Layers3, PackageCheck, Pencil, Plus, ShieldCheck, Wallet } from "lucide-react";
import { checks, expansionLimits, regions, routes, type ExpansionPlan, type Market } from "@/lib/expansion/model";
import { expenseKeys, marketSignal, rankMarkets, rateUsable, sensitivityMatrix, type Basket, type MarketResult, type proposeBasket } from "@/lib/expansion/calculate";
import { displayDay, expenseLabels, marketLabel, planInteger, planMoney, planPercent, planRate, proofLabels, rateLabels, targetText } from "@/lib/expansion/presentation";

export type Proposal = ReturnType<typeof proposeBasket>;
export const valueClass = (value: number | null) => value !== null && value < 0 ? "exp-negative" : undefined;
function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return <div className="panel exp-empty"><span className="exp-round"><Globe2 size={22} aria-hidden="true" /></span><h3>{title}</h3><p>{text}</p>{action}</div>;
}
function RegionChip({ market }: { market: Market }) { return <span className={`exp-region exp-region-${market.region}`} aria-hidden="true">{market.region}</span>; }
function State({ result }: { result: MarketResult }) {
  const tone = !rateUsable(result) ? "warn" : marketSignal(result) === "positive" ? "good" : "danger";
  return <span className={`exp-pill exp-pill-${tone}`}><i aria-hidden="true" />{marketLabel(result)}</span>;
}
function Notice({ children }: { children: ReactNode }) { return <div className="exp-notice"><CircleAlert size={19} aria-hidden="true" /><div>{children}</div></div>; }

function GlobeDrawing() {
  return <svg className="exp-orbits" width="520" height="256" viewBox="0 0 520 256" aria-hidden="true">
    <defs><linearGradient id="exp-orbit-line" x1="0" x2="1"><stop stopColor="#def49b" /><stop offset="1" stopColor="#65cfc0" /></linearGradient></defs>
    <g fill="none" stroke="#8bd1c4" strokeWidth=".85" opacity=".36">
      <circle cx="309" cy="130" r="118" /><ellipse cx="309" cy="130" rx="87" ry="118" /><ellipse cx="309" cy="130" rx="45" ry="118" /><path d="M309 12v236m-118-118h236m-223-54h210m-210 108h210m-173-103c34-17 111-17 137 0m-137 103c34 17 111 17 137 0" />
      <circle cx="309" cy="130" r="139" strokeDasharray="2 5" /><path d="M80 130h425m-208-13h24m-12-12v24" />
    </g>
    <g stroke="url(#exp-orbit-line)" strokeWidth="1.8" fill="none"><path d="M203 149Q265 81 315 98T404 145" /><path d="M315 98Q334 36 406 79M203 149Q251 198 350 181" strokeDasharray="5 5" /></g>
    <g fill="#e5f7af" stroke="#234f4b" strokeWidth="2"><circle cx="203" cy="149" r="5" /><circle cx="315" cy="98" r="6" /><circle cx="404" cy="145" r="5" /><circle cx="406" cy="79" r="4" /><circle cx="350" cy="181" r="4" /></g>
    <circle cx="315" cy="98" r="13" fill="none" stroke="#dff5a4" strokeOpacity=".7" />
  </svg>;
}

export function ExpansionHero({ plan, results, basket, onSettings }: { plan: ExpansionPlan; results: MarketResult[]; basket: Basket; onSettings: () => void }) {
  const valid = results.filter(rateUsable), best = rankMarkets(valid)[0];
  return <>
    <section className="exp-hero" aria-labelledby="exp-plan-title">
      <GlobeDrawing />
      <div className="exp-hero-main"><p className="exp-eyebrow"><Compass size={15} aria-hidden="true" /> PAZARA GİRİŞ ÇALIŞMASI</p><h2 id="exp-plan-title" tabIndex={-1}>{plan.title}</h2><p>Yerel fiyatı, kur ve iade baskısını ortak rapor parasında kıyaslayın. Sonra bütçe ve adet sınırına sığan denemeyi seçin.</p>
        <div className="exp-hero-badges"><span>{plan.sku}</span><span>{displayDay(plan.on)} · Plan günü</span><span>{plan.base} · Rapor parası</span></div>
      </div>
      <div className="exp-hero-aside"><span className="exp-hero-source"><i aria-hidden="true" />{plan.owner ? "ÖZEL PLAN · TAHMİN" : plan.source === "sample" || plan.basis ? "SENTETİK ÖRNEK" : "YEREL VARSAYIM"}</span><button type="button" className="exp-hero-settings" onClick={onSettings}><Pencil size={15} aria-hidden="true" /> Plan ayarları</button></div>
    </section>
    <dl className="panel exp-metrics">
      <div><dt><Globe2 size={16} aria-hidden="true" /> Senaryo kapsamı</dt><dd>{planInteger(results.length)} <small>senaryo</small><span className="exp-stat-note">{valid.length} sepette hesaplanabilir</span></dd></div>
      <div><dt><Layers3 size={16} aria-hidden="true" /> Stres kıyasında ilk</dt><dd className={valueClass(best?.stress?.total ?? null)}>{planMoney(best?.stress?.total ?? null, plan.base)}<span className="exp-stat-note">{best ? best.market.name : "Uygun kur veya senaryo yok"}</span></dd></div>
      <div><dt><Wallet size={16} aria-hidden="true" /> Sermaye sınırı</dt><dd>{planMoney(plan.budget, plan.base)}<span className="exp-stat-note">Girişte ayrılacak üst limit</span></dd></div>
      <div><dt><PackageCheck size={16} aria-hidden="true" /> Seçili deneme</dt><dd className={basket.overUnits ? "exp-negative" : undefined}>{planInteger(basket.units)} <small>/ {planInteger(plan.capacity)} adet</small><span className="exp-stat-note">{basket.rows.length} senaryo sepette</span></dd></div>
    </dl>
  </>;
}

export function ExpansionCompare({ plan, results, proposal, openEconomy, openBasket, add }: { plan: ExpansionPlan; results: MarketResult[]; proposal: Proposal; openEconomy: (id: string) => void; openBasket: () => void; add: () => void }) {
  const [filter, setFilter] = useState("all"), [sort, setSort] = useState("stress");
  if (!results.length) return <Empty title="Karşılaştırılacak pazar yok" text="Ürün maliyeti, bütçe ve adet için plan ayarlarını düzenleyin. Ardından bir pazar senaryosuyla başlayın." action={<button type="button" className="button button-primary" onClick={add}><Plus size={16} aria-hidden="true" /> İlk senaryoyu ekle</button>} />;
  const ranked = rankMarkets(results);
  const rankOf = new Map(ranked.map(({ market }, i) => [market.id, i + 1]));
  const visible = ranked.filter((row) => filter === "all" || (filter === "usable" ? rateUsable(row) : marketSignal(row) !== "positive"));
  if (sort !== "stress") visible.sort((a, b) => {
    if (rateUsable(a) !== rateUsable(b)) return Number(rateUsable(b)) - Number(rateUsable(a));
    return (sort === "normal" ? (b.normal?.total ?? -Infinity) - (a.normal?.total ?? -Infinity) : (a.reserve ?? Infinity) - (b.reserve ?? Infinity)) || rankOf.get(a.market.id)! - rankOf.get(b.market.id)!;
  });
  const max = Math.max(1, ...results.flatMap((row) => [Math.abs(row.normal?.total ?? 0), Math.abs(row.stress?.total ?? 0)]));
  return <div className="exp-compare-grid">
    <section className="panel exp-card exp-ranking" aria-labelledby="exp-compare-title">
      <header className="exp-card-head"><div><p className="exp-step">01 / PAZAR KIYASI</p><h3 id="exp-compare-title">Hangi rota daha dayanıklı?</h3><p>Tek seferlik gider sonrası tahmini deneme katkısı · {plan.base}</p></div></header>
      <div className="exp-filter"><label>Görünüm<select aria-label="Görünüm" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">Tüm senaryolar</option><option value="usable">Kur durumu uygun</option><option value="review">İzlenecek senaryolar</option></select></label>
        <label>Sıralama<select aria-label="Sıralama" value={sort} onChange={(event) => setSort(event.target.value)}><option value="stress">Stres katkısı ↓</option><option value="normal">Baz katkı ↓</option><option value="reserve">Sermaye gereği ↑</option></select></label></div>
      {!visible.length ? <p className="exp-zero-results">Bu filtreye uyan senaryo yok.</p> : <ul className="exp-rank-list">{visible.map((row, index) => {
        const { market, normal, stress } = row;
        return <li key={market.id}><button type="button" className="exp-market-row" onClick={() => openEconomy(market.id)} aria-label={`Birim ekonomisini aç: ${market.name}`} aria-describedby={`exp-values-${market.id} exp-state-${market.id}`}>
          <span className="exp-row-market"><small className="exp-row-index">{String(index + 1).padStart(2, "0")}</small><RegionChip market={market} /><span className="exp-market-name"><strong>{market.name}</strong><span>{routes[market.route]} · {market.currency} · {planInteger(market.units)} adet</span></span></span>
          <span className="exp-row-bars" id={`exp-values-${market.id}`}>{([normal?.total ?? null, stress?.total ?? null]).map((value, i) => <span className="exp-mini-meter" key={i}><span>{i ? "Stres" : "Baz"}</span><i aria-hidden="true"><b className={value === null ? "" : value < 0 ? "exp-bar-red" : i ? "exp-bar-blue" : "exp-bar-green"} style={{ width: `${value === null ? 0 : Math.max(value ? 3 : 0, Math.abs(value) / max * 100)}%` }} /></i><strong className={valueClass(value)}>{planMoney(value, plan.base)}</strong></span>)}</span>
          <span className="exp-row-status" id={`exp-state-${market.id}`}><State result={row} /><ArrowUpRight size={17} aria-hidden="true" /></span>
        </button></li>;
      })}</ul>}
    </section>
    <aside className="exp-side-stack">
      <section className="panel exp-card exp-suggestion"><span className="exp-round"><Compass size={20} aria-hidden="true" /></span><p className="exp-step">DENEME ÖNERİSİ</p><h3>{proposal.ids.length ? `${proposal.ids.length} senaryo sınırlar içinde` : "Sınırlara uyan öneri yok"}</h3>
        <p>{proposal.ids.length ? proposal.ids.map((id) => results.find(({ market }) => market.id === id)?.market.name).join(" · ") : "Sermaye, adet, tarihli kur ve pozitif stres katkısı birlikte aranır."}</p>
        {proposal.ids.length > 0 && <dl><div><dt>Stres katkısı</dt><dd>{planMoney(proposal.stress, plan.base)}</dd></div><div><dt>Ayrılacak sermaye</dt><dd>{planMoney(proposal.reserve, plan.base)}</dd></div><div><dt>Deneme kapsamı</dt><dd>{planInteger(proposal.units)} adet</dd></div></dl>}
        <button type="button" className="button button-primary" onClick={openBasket}>Deneme planını aç <ArrowRight size={16} aria-hidden="true" /></button>
      </section>
      <section className="panel exp-card exp-caution"><span className="exp-round"><ShieldCheck size={20} aria-hidden="true" /></span><h3>Plan ≠ gerçekleşen satış</h3><p>Canlı kur veya vergi tarifesi çekilmez. Kur günü, komisyon, gümrük ve iade koşullarını kaynağından kontrol edin.</p></section>
    </aside>
  </div>;
}

export function ExpansionEconomy({ plan, row, rows, select, edit, copy, add }: { plan: ExpansionPlan; row: MarketResult | undefined; rows: MarketResult[]; select: (id: string) => void; edit: (market: Market) => void; copy: (market: Market) => void; add: () => void }) {
  const [stressMode, setStressMode] = useState(false);
  if (!row) return <Empty title="Birim ekonomisi için senaryo ekleyin" text="Her pazarda yerel fiyat ve giderler ayrı; karşılaştırma rapor parasında." action={<button type="button" className="button button-primary" onClick={add}>Senaryo ekle</button>} />;
  const { market, normal, stress } = row;
  const current = stressMode ? stress : normal;
  const max = current ? Math.max(1, Math.abs(current.net), ...Object.values(current.expenses), Math.abs(current.unit)) : 1;
  return <div className="exp-economy-stack">
    <div className="panel exp-card exp-econ-toolbar">
      <label>İncelenen senaryo<select aria-label="İncelenen senaryo" value={market.id} onChange={(event) => select(event.target.value)}>{rows.map(({ market: candidate }) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}</select></label>
      <div className="exp-toggle" role="group" aria-label="Hesap koşulu"><button type="button" aria-pressed={!stressMode} onClick={() => setStressMode(false)}>Baz</button><button type="button" aria-pressed={stressMode} onClick={() => setStressMode(true)}>Stres</button></div>
      <div className="exp-inline-actions"><button type="button" className="button button-neutral" disabled={rows.length >= expansionLimits.markets} onClick={() => copy(market)}><Copy size={15} aria-hidden="true" /> Alternatif oluştur</button><button className="button button-primary" type="button" onClick={() => edit(market)}><Pencil size={15} aria-hidden="true" /> Girdileri düzenle</button></div>
    </div>
    {row.rate === "missing" || row.rate === "future" ? <Notice><strong>{rateLabels[row.rate]}.</strong> Bu senaryo için katkı, fiyat eşiği veya sermaye üretilmez. Tarihli bir kur ekleyin ya da plan gününü kontrol edin.</Notice>
      : row.rate === "stale" ? <Notice><strong>Eski kurla taslak.</strong> Tutarlar karşılaştırma içindir; bu senaryo güncel kur girilene kadar sepet hesabına katılmaz.</Notice> : null}
    <div className="exp-econ-grid">
      <section className="panel exp-card exp-breakdown" aria-labelledby="exp-econ-title">
        <header className="exp-card-head"><div><p className="exp-step">02 / BİRİM EKONOMİSİ</p><h3 id="exp-econ-title">{market.name}</h3><p>{stressMode ? `Stres: ${market.currency === plan.base ? "dönüşüm yok" : `yabancı kur −${planPercent(plan.rateShockBps)}`}, iade +${planPercent(plan.returnShockBps).slice(1)} puan.` : "Baz: girilen fiyat, kur, iade ve giderler."}</p></div><State result={row} /></header>
        {current ? <>
          <dl className="exp-econ-thresholds">
            <div><dt>Birim katkı</dt><dd className={valueClass(current.unit)}>{planMoney(current.unit, plan.base)}<span>{current.marginBps === null ? "Marj yok" : `${planPercent(current.marginBps)} katkı marjı`}</span></dd></div>
            <div><dt>Başa baş brüt fiyat</dt><dd>{targetText(current.priceFloor, market.currency)}<span>{planInteger(market.units)} adette, kurulum dâhil</span></dd></div>
            <div><dt>Başa baş adet</dt><dd>{targetText(current.ordersFloor, "units")}<span>Bugünkü senaryo fiyatıyla</span></dd></div>
          </dl>
          <div className="exp-bridge" role="group" aria-label="Birim katkı bileşenleri">
            {[{ label: "İade ve vergi sonrası satış", amount: current.net, type: "green" }, ...expenseKeys.map((key) => ({ label: expenseLabels[key], amount: -current.expenses[key], type: "blue" })),
              ...(current.rounding ? [{ label: "Küçük birim yuvarlama farkı", amount: current.rounding, type: "blue" }] : [])].map(({ label, amount, type }) => <div className="exp-bridge-line" key={label}>
              <span>{label}</span><i aria-hidden="true"><b className={`exp-bar-${type}`} style={{ width: `${Math.abs(amount) / max * 100}%` }} /></i><strong>{planMoney(amount === 0 ? 0 : amount, plan.base)}</strong>
            </div>)}
          </div>
          <div className="exp-econ-foot"><div><span>{planInteger(market.units)} adette katkı · kurulum sonrası</span><strong className={valueClass(current.total)}>{planMoney(current.total, plan.base)}</strong></div><div><span>Kurulum gideri</span><strong>{planMoney(market.launch, plan.base)}</strong></div></div>
        </> : <p className="exp-zero-results">Hesap için kullanılabilir oran bekleniyor.</p>}
      </section>
      <section className="panel exp-card exp-input-summary"><p className="exp-step">KAYNAK VE VARSAYIMLAR</p><h3>Girdi fişi</h3><dl>
        <div><dt>Satış yolu</dt><dd>{routes[market.route]}</dd></div><div><dt>Brüt birim fiyat</dt><dd>{planMoney(market.price, market.currency)}</dd></div>
        <div><dt>Vergi / komisyon</dt><dd>{planPercent(market.taxBps)} / {planPercent(market.feeBps)}</dd></div><div><dt>İade</dt><dd>{planPercent(current?.returnsBps ?? market.returnBps)}</dd></div>
        <div><dt>Kur yönü</dt><dd>{market.rate ? `1 ${market.currency} = ${planRate(market.rate.micros)} ${plan.base}` : rateLabels[row.rate]}</dd></div>
        {market.rate && <div><dt>Kur günü ve notu</dt><dd>{displayDay(market.rate.on)} · {market.rate.ref}</dd></div>}
        <div><dt>Hazırlık dayanağı</dt><dd>{row.reviewed}/{checks.length}</dd></div>
      </dl><p>Komisyon tüm gönderimlerin brüt fiyatı üzerinden kesilir. İade tam bedeldir; ürün maliyeti geri kazanılmış sayılmaz.</p></section>
    </div>
    {normal && <Sensitivity plan={plan} market={market} stale={row.rate === "stale"} />}
  </div>;
}

function Sensitivity({ plan, market, stale }: { plan: ExpansionPlan; market: Market; stale: boolean }) {
  const { cuts, returns, cells } = sensitivityMatrix(plan, market);
  return <section className="panel exp-card exp-matrix" aria-labelledby="exp-matrix-title">
    <header className="exp-card-head"><div><p className="exp-step">KUR × İADE</p><h3 id="exp-matrix-title">Hassasiyet matrisi</h3><p>{planInteger(market.units)} adette kurulum sonrası katkı. Yerel fiyat sabit.{stale ? " Eski kurla taslak." : ""}</p></div></header>
    <table><caption className="sr-only">Kur düşüşü ve iade artışına göre deneme katkısı ({plan.base})</caption>
      <thead><tr><th scope="col">Kur düşüşü</th>{returns.map((added) => <th scope="col" key={added}>İade +{planPercent(added).slice(1)} puan</th>)}</tr></thead>
      <tbody>{cuts.map((cut, i) => <tr key={cut}><th scope="row">{market.currency === plan.base ? "Dönüşüm yok" : planPercent(cut)}</th>{cells[i].map((money, j) => <td key={returns[j]} className={money !== null && money < 0 ? "exp-matrix-negative" : "exp-matrix-positive"}><strong>{planMoney(money, plan.base)}</strong>{i === 0 && j === 0 ? <small>Baz</small> : i === cuts.length - 1 && j === returns.length - 1 ? <small>Seçilen stres</small> : null}</td>)}</tr>)}</tbody>
    </table>
  </section>;
}

function Capacity({ title, value, limit, format, invalid }: { title: string; value: number | null; limit: number; format: (value: number) => string; invalid?: boolean }) {
  const fill = value === null ? 0 : limit === 0 ? value ? 100 : 0 : Math.min(100, value / limit * 100);
  return <div className="exp-capacity"><span>{title}</span><strong className={invalid ? "exp-negative" : undefined}>{value === null ? "Belirsiz" : format(value)} <small>/ {format(limit)}</small></strong><i aria-hidden="true"><b className={invalid ? "exp-bar-red" : "exp-bar-green"} style={{ width: `${fill}%` }} /></i></div>;
}
export function ExpansionBasket({ plan, results, basket, proposal, toggle, apply, proof, settings, launch }: { plan: ExpansionPlan; results: MarketResult[]; basket: Basket; proposal: Proposal; toggle: (id: string) => void; apply: () => void; proof: (market: Market) => void; settings: () => void; launch: () => void }) {
  const money = (number: number) => planMoney(number, plan.base);
  const same = plan.selected.length === proposal.ids.length && proposal.ids.every((id) => plan.selected.includes(id));
  const fits = !!basket.totals && basket.rows.length > 0 && !basket.overBudget && !basket.overUnits;
  return <div className="exp-basket-grid">
    <section className="panel exp-card exp-select-card" aria-labelledby="exp-basket-title"><header className="exp-card-head"><div><p className="exp-step">03 / DENEME PLANI</p><h3 id="exp-basket-title">Deneme sepeti</h3><p>Alternatif satış yollarından pazar başına en çok bir senaryo. Seçim işlem başlatmaz.</p></div></header>
      {!results.length ? <p className="exp-zero-results">Önce pazar kıyasına bir senaryo ekleyin.</p> : <ul className="exp-basket-list">{rankMarkets(results).map((row) => {
        const { market, reserve } = row;
        return <li className="exp-basket-row" key={market.id}><label><input type="checkbox" checked={plan.selected.includes(market.id)} onChange={() => toggle(market.id)} aria-label={`Sepete al: ${market.name}`} /><RegionChip market={market} /><span><strong>{market.name}</strong><small>{planInteger(market.units)} adet · {rateUsable(row) ? planMoney(reserve, plan.base) : rateLabels[row.rate]}</small></span></label>
          <button type="button" className="button button-neutral button-compact exp-proof-button" aria-label={`Dayanakları düzenle: ${market.name}`} onClick={() => proof(market)}><ClipboardList size={16} aria-hidden="true" /> {row.reviewed}/{checks.length} dayanak</button>
        </li>;
      })}</ul>}
      <div className="exp-basket-recommend"><Compass size={20} aria-hidden="true" /><div><strong>{proposal.ids.length ? `${proposal.ids.length} uygun senaryo önerisi` : "Kısıtlara uyan öneri yok"}</strong><p>{proposal.ids.length ? `${proposal.ids.map((id) => results.find(({ market }) => market.id === id)?.market.name).join(" + ")} · stres ${money(proposal.stress)}` : "Öneri; tarihli kur ve pozitif stres katkısına sahip seçenekleri, adet ve sermaye sınırları içinde birleştirir."}</p></div>
        <button type="button" className="button button-primary" disabled={!proposal.ids.length || same} onClick={apply}>{same && proposal.ids.length ? "Öneri uygulanmış" : "Öneriyi sepete al"}</button>
      </div>
    </section>
    <aside className="exp-side-stack">
      <section className="panel exp-card exp-basket-summary"><div className="exp-card-head"><div><p className="exp-step">KAPASİTE VE SERMAYE</p><h3>Plan sınırları</h3></div><Wallet size={20} aria-hidden="true" /></div>
        <Capacity title="Ayrılacak sermaye" value={basket.totals?.reserve ?? null} limit={plan.budget} invalid={!!basket.overBudget} format={money} />
        <Capacity title="Deneme adedi" value={basket.units} limit={plan.capacity} invalid={basket.overUnits} format={(v) => `${planInteger(v)} adet`} />
        {basket.duplicates.length > 0 && <Notice><strong>Alternatifler çakışıyor.</strong> {basket.duplicates.map((code) => regions[code]).join(", ")}: her pazar için birini bırakın.</Notice>}
        {basket.unresolved.length > 0 && <Notice><strong>Kur kontrolü gerekli.</strong> {basket.unresolved.map(({ market }) => market.name).join(", ")}. Eksik bir toplam gösterilmez.</Notice>}
        {(basket.overBudget || basket.overUnits) && <Notice><strong>Plan sınırı aşılıyor.</strong> {basket.overBudget ? "Sermaye" : ""}{basket.overBudget && basket.overUnits ? " ve " : ""}{basket.overUnits ? "Adet" : ""} sınırını kontrol edin.</Notice>}
        {fits && <p className="exp-fits"><BadgeCheck size={16} aria-hidden="true" /> Hesaplanan sepet iki sınıra da sığıyor.</p>}
        <dl><div><dt>Baz katkı</dt><dd className={valueClass(basket.totals?.normal ?? null)}>{planMoney(basket.totals?.normal ?? null, plan.base)}</dd></div><div><dt>Stres katkısı</dt><dd className={valueClass(basket.totals?.stress ?? null)}>{planMoney(basket.totals?.stress ?? null, plan.base)}</dd></div></dl>
        <div className="exp-inline-actions exp-basket-actions"><button type="button" className="button button-neutral" onClick={settings}>Sınırları düzenle</button>
          {basket.rows.length > 0 && <button type="button" className="button button-primary" onClick={launch}>Lansman hazırlığına geç <ArrowRight size={15} aria-hidden="true" /></button>}</div>
      </section>
      <section className="panel exp-card exp-caution"><span className="exp-round"><CircleDollarSign size={20} aria-hidden="true" /></span><h3>Tahsilat öncesi maliyet</h3><p>Sermaye, iki durumda daha yüksek olan gideri ayırır; tahsilat günlerini modellemez. Dayanaklar {basket.reviewed}/{basket.rows.length * checks.length}. Tamamlanan notlar lansman onayı değildir.</p></section>
    </aside>
    {basket.rows.length > 0 && <section className="panel exp-card exp-readiness" aria-labelledby="exp-readiness-title"><header className="exp-card-head"><div><p className="exp-step">UYGULAMADAN ÖNCE</p><h3 id="exp-readiness-title">Hazırlık kontrolü</h3><p>Yalnız seçili senaryolar. Referanslar elle girilir ve planla taşınır.</p></div></header><div className="exp-proof-grid">
      {basket.rows.map(({ market, reviewed }) => <article key={market.id}><h4>{market.name} <span className="exp-pill">{reviewed}/{checks.length}</span></h4><ul>{checks.map((check) => {
        const item = market.proofs[check];
        const settled = !!item && item.on <= plan.on;
        return <li key={check}><span>{settled ? <BadgeCheck size={17} className="exp-proof-ok" aria-hidden="true" /> : <ArrowDownRight size={16} aria-hidden="true" />}{proofLabels[check]}</span><small>{settled && item ? `${displayDay(item.on)} · ${item.ref}` : item ? "Dayanak günü planın ilerisinde" : "Dayanak bekliyor"}</small></li>;
      })}</ul></article>)}
    </div></section>}
  </div>;
}
