"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Banknote, CalendarClock, CircleAlert, Clock3, ReceiptText, ShieldCheck, Truck, Wallet } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { paginate } from "@/lib/ledger/view";
import type { BalanceDay, CashDecision, CashLineState, CashReport, PayoutBasis } from "@/lib/cash/model";
import { StatCard } from "../stat-card";
import { amount, BatchBadge, Pages, signed } from "../ledger/common";
import { Dialog, EmptyState, SectionTitle, TextLink } from "../ui";

const stateInfo: Record<CashLineState, [string, string, string]> = {
  included: ["Dahil", "green", "Girilen vade, kaynak ve tutar bu projeksiyona alındı."],
  overdue_payment: ["Geciken açık ödeme", "amber", "Kesimde açık olduğu bildirilen eski vade ilk plan gününe taşındı."],
  outside: ["Ufuk dışında", "neutral", "Vade seçilen dönemi aştığı için bakiyeye eklenmedi."],
  past_due: ["Yeni vade gerekli", "amber", "Geçmiş tahsilat vadesi geleceğe otomatik taşınmadı."],
  unknown_batch: ["Hakediş bulunamadı", "amber", "Bu kanal ve referans, seçilen defter sürümü ve kesiminde yok."],
  missing_statement: ["Ekstre yok", "amber", "Hakediş dağıtımı tek başına nakit dayanağı değildir."],
  nonpositive_statement: ["Pozitif ekstre yok", "amber", "Sıfır veya negatif ekstre alacak olarak takvime girmez."],
  negative_bank: ["Banka neti negatif", "amber", "Ters hareketler önce incelenmeli; takvim tahsilat tutarını artırmadı."],
  fully_received: ["Açık tutar yok", "blue", "Kayıtlı banka toplamı pozitif ekstreyi karşılıyor."],
  exceeds_balance: ["Açık tutarı aşıyor", "red", "İleri tarihli taksitlerin toplamı açık ekstreden fazla. Hangi satırın kalacağı varsayılmadı."],
};

const compactTry = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", notation: "compact", maximumFractionDigits: 1 });
function CashChart({ report }: { report: CashReport }) {
  const { calendar, settings: { opening, floor, asOf }, tracks } = report;
  const points = [{ date: asOf, baseBalance: opening, stressBalance: opening }, ...calendar];
  const low = Math.min(floor, 0, ...points.map((p) => p.stressBalance)), high = Math.max(floor, 0, ...points.map((p) => p.baseBalance));
  const pad = Math.max(100, (high - low) * .06), bottom = low - pad, top = high + pad;
  const x = (i: number) => 68 + i * 670 / Math.max(1, points.length - 1);
  const y = (n: number) => 177 - (n - bottom) * 150 / (top - bottom);
  const normal = points.map((p, i) => `${x(i)},${y(p.baseBalance)}`).join(" ");
  const stress = points.map((p, i) => `${x(i)},${y(p.stressBalance)}`).join(" ");
  const lowIndex = points.findIndex(({ date }) => date === tracks.stress.minDay);
  const ticks = Array.from({ length: 4 }, (_, i) => bottom + (top - bottom) * i / 3);
  const dates = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  return <figure className="cash-chart">
    <figcaption><span><i /> Normal plan</span><span><i /> Stres planı</span><span><i /> Hedef tampon</span></figcaption>
    <div className="cash-svg-frame" tabIndex={0} role="region" aria-label="Nakit eğrileri grafiği">
      <svg viewBox="0 0 760 210" role="img" aria-label={`Normal en düşük ${amount(tracks.base.minimum)}; stres en düşük ${amount(tracks.stress.minimum)}; kasa tamponu ${amount(floor)}.`}>
        {ticks.map((tick) => <g key={tick}><line x1="68" x2="738" y1={y(tick)} y2={y(tick)} className="cash-gridline" /><text x="60" y={y(tick) + 4} textAnchor="end">{compactTry.format(tick / 100)}</text></g>)}
        <line x1="68" x2="738" y1={y(floor)} y2={y(floor)} className="cash-floor-line" />
        <polygon points={`68,177 ${normal} 738,177`} className="cash-area" />
        <polyline points={normal} className="cash-normal-line" /><polyline points={stress} className="cash-stress-line" />
        {lowIndex >= 0 && <circle cx={x(lowIndex)} cy={y(tracks.stress.minimum)} r="4.5" className="cash-stress-dot" />}
        {dates.map((i) => <text key={i} x={x(i)} y="202" textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}>{dateLabel(points[i].date)}</text>)}
      </svg>
    </div>
  </figure>;
}

function payoutHref(report: CashReport, basis: PayoutBasis, workspace?: string) {
  return `/finans-defteri?${new URLSearchParams({ ...(workspace ? { workspace } : { demo: "1" }),
    version: String(report.ledger.version), from: basis.from, to: report.settings.asOf, channel: basis.channel, batch: basis.batch })}`;
}
function LineBadge({ state }: { state: CashLineState }) { const [label, color] = stateInfo[state]; return <span className={`badge badge-${color}`}>{label}</span>; }
function lineKind(row: CashDecision) {
  const { line } = row;
  return line.kind === "payout" ? "Pazaryeri tahsilatı" : line.kind === "receipt" ? line.confidence === "expected" ? "Beklenen dış giriş" : "Taahhütlü dış giriş" : line.kind === "purchase" ? "Alım sepeti varsayımı" : "Açık ödeme";
}
function Decision({ row, report, workspace }: { row: CashDecision; report: CashReport; workspace?: string }) {
  const { line, base, stress, evidence, state } = row;
  const negative = line.kind === "payment" || line.kind === "purchase";
  return <details className="cash-decision">
    <summary>
      <span><strong>{line.label}</strong><small>{dateLabel(line.due)} · {lineKind(row)}{line.kind === "payout" ? ` · ${line.batch}` : ""}</small></span>
      <span className="cash-decision-amount">{signed(negative ? -line.amount : line.amount)}</span><LineBadge state={state} />
    </summary>
    <div className="cash-decision-body">
      <p>{stateInfo[state][2]} {line.record && report.file && <>Girdi: {report.file.name} · kayıt {line.record}.</>}</p>
      {base && <dl className="detail-list"><div><dt>Normal</dt><dd>{dateLabel(base.date, true)} · {signed(base.amount)}</dd></div>
        {stress && <div><dt>Stres</dt><dd>{dateLabel(stress.date, true)} · {signed(stress.amount)}{!stress.inHorizon && " · ufuk dışında"}</dd></div>}</dl>}
      {evidence && <><dl className="detail-list"><div><dt>Kesimde ekstre</dt><dd>{amount(evidence.posted)}</dd></div><div><dt>Kesimde banka</dt><dd>{amount(evidence.bank)}</dd></div><div><dt>Takvime üst sınır</dt><dd>{amount(evidence.eligible)}</dd></div></dl>
        <div className="cash-source-actions"><BatchBadge status={evidence.status} /><TextLink href={payoutHref(report, evidence, workspace)}>Hakediş dayanağını aç</TextLink></div></>}
      {line.kind === "purchase" && report.purchase && <TextLink href={workspace ? `/stok-planlayici?${new URLSearchParams({ workspace, plan: report.purchase.id })}` : "/stok-planlayici?demo=1"}>Kaynak stok planı</TextLink>}
    </div>
  </details>;
}

function DayDrawer({ day, report, workspace, onClose }: { day: BalanceDay; report: CashReport; workspace?: string; onClose: () => void }) {
  const opening = day.date === report.settings.asOf;
  const all = report.rows.filter(({ base, stress }) => base?.date === day.date || (stress?.inHorizon && stress.date === day.date));
  return <Dialog title={`${dateLabel(day.date, true)} · Nakit dayanağı`} description={opening ? "Banka kapanış bakiyesi varsayımı" : "Projeksiyon · gün sonu"} variant="drawer" icon={CalendarClock} onClose={onClose}>
    <div className="ops-drawer">
      <dl className="detail-list"><div><dt>Normal bakiye</dt><dd>{amount(day.baseBalance)}</dd></div><div><dt>Stres bakiyesi</dt><dd>{amount(day.stressBalance)}</dd></div>
        <div><dt>Kasa tamponu</dt><dd>{amount(report.settings.floor)}</dd></div><div><dt>Taahhütlü giriş / çıkış</dt><dd>{amount(day.committed)} / {amount(day.out)}</dd></div>
        <div><dt>Beklenen giriş · normal / stres</dt><dd>{amount(day.baseExpected)} / {amount(day.stressExpected)}</dd></div></dl>
      {opening && <p className="detail-note">Girilen bakiye, kesim günü sonundaki bağımsız banka kapanışıdır. Kesime kadarki banka hareketleri yeniden eklenmedi.</p>}
      {all.length > 0 ? <div className="cash-decisions">{all.map((row) => <Decision row={row} key={row.line.id} report={report} workspace={workspace} />)}</div> : !opening && <p>Bu günde bakiyeyi değiştiren plan satırı yok.</p>}
    </div>
  </Dialog>;
}

function PurchaseCard({ report, workspace }: { report: CashReport; workspace?: string }) {
  const purchase = report.purchase, room = report.paymentRoom;
  if (!purchase || !room) return null;
  const planLink = workspace ? `/stok-planlayici?${new URLSearchParams({ workspace, plan: purchase.id })}` : "/stok-planlayici?demo=1";
  return <section className="panel cash-purchase">
    <SectionTitle title="Alım sepetinin nakit etkisi" caption={`${number(purchase.skuCount)} SKU · Ödeme vadesi ${dateLabel(purchase.due, true)} · ${amount(purchase.cost)}`}><TextLink href={planLink}>Stok planını aç</TextLink></SectionTitle>
    <div className="cash-room-grid">
      <div><Truck size={17} /><span><strong>Normal · bu vadede üst sınır</strong><b>{amount(room.base.limit)}</b><small>{room.base.firstFit ? `Tamponu koruyan ilk vade ${dateLabel(room.base.firstFit, true)}` : "Bu ufukta sepet tutarı tamponla sığmıyor"}</small></span></div>
      <div><ShieldCheck size={17} /><span><strong>Stres · bu vadede üst sınır</strong><b>{amount(room.stress.limit)}</b><small>{room.stress.firstFit ? `Tamponu koruyan ilk vade ${dateLabel(room.stress.firstFit, true)}` : "Bu ufukta sepet tutarı tamponla sığmıyor"}</small></span></div>
    </div>
    <p className="ledger-table-note">Tutarlar, diğer vadeler aynı kalırsa bu tek günde tamponu bozmadan ödenebilecek üst sınırdır. — önceki bir günde tampon zaten sağlanmıyor demektir. Ödeme emri değildir.</p>
  </section>;
}

export function CalendarReport({ report, workspace, title = "Nakit takvimi", tools, focus, evidenceFirst = false }: {
  report: CashReport; workspace?: string; title?: string; tools?: ReactNode; focus?: string; evidenceFirst?: boolean;
}) {
  const [tab, setTab] = useState<"days" | "lines">(evidenceFirst ? "lines" : "days");
  const [filter, setFilter] = useState(evidenceFirst ? "review" : "all");
  const [page, setPage] = useState(1), [selected, setSelected] = useState<string | null>(focus ?? null);
  const { settings, tracks, totals } = report;
  const day = selected === settings.asOf ? { date: selected, baseBalance: settings.opening, stressBalance: settings.opening, committed: 0, baseExpected: 0, stressExpected: 0, out: 0 } : report.calendar.find((d) => d.date === selected);
  const list = useMemo(() => tab === "days" ? report.calendar.filter((d) => filter !== "risk" || d.stressBalance < settings.floor)
    : report.rows.filter(({ state }) => filter !== "review" || state !== "included"), [filter, report, settings.floor, tab]);
  const pageOf = paginate<BalanceDay | CashDecision>(list, page, 12);
  function switchTab(next: typeof tab) { setTab(next); setFilter("all"); setPage(1); }
  const stressOnly = tracks.base.gap === 0 && tracks.stress.gap > 0;
  return <>
    <div className="kpi-grid studio-stats cash-stats">
      <StatCard icon={Wallet} label="Kesimde banka bakiyesi" value={amount(settings.opening)} caption={`${dateLabel(settings.asOf, true)} gün sonu · girilen tutar`} />
      <StatCard icon={Banknote} label="Normal plan · en düşük" value={amount(tracks.base.minimum)} caption={`${dateLabel(tracks.base.minDay)} · Kapanış ${amount(tracks.base.closing)}`} />
      <StatCard icon={Clock3} label="Stres planı · en düşük" value={amount(tracks.stress.minimum)} caption={`${dateLabel(tracks.stress.minDay)} · Kapanış ${amount(tracks.stress.closing)}`} />
      <StatCard featured={tracks.stress.gap ? "warning" : true} icon={tracks.stress.gap ? CircleAlert : ShieldCheck} label="Streste tampon açığı" value={amount(tracks.stress.gap)} caption={tracks.stress.firstBelow ? `İlk gün ${dateLabel(tracks.stress.firstBelow)} · ${tracks.stress.daysBelow} ileri gün` : "Seçili ufukta tampon altı yok"} />
    </div>
    <section className="panel cash-overview">
      <SectionTitle title={title} caption={`${dateLabel(settings.asOf, true)} kesimi · ${settings.horizon} gün · ${report.rules}`}>{tools}</SectionTitle>
      <div className="cash-overview-grid">
        <CashChart report={report} />
        <aside className="cash-explain">
          <span className={`badge ${tracks.base.gap ? "badge-red" : stressOnly ? "badge-amber" : "badge-green"}`}>{tracks.base.gap ? "Normal planda da açık" : stressOnly ? "Streste tampon altı" : "Tampon korunuyor"}</span>
          <h3>{stressOnly ? "Vade gecikmesine duyarlı" : "Varsayım ve kapsam"}</h3>
          <p>Streste beklenen girişler {settings.delay} gün ötelenir ve %{settings.rate} alınır. Açık ödemeler ve taahhütlü dış girişler değişmez.</p>
          <dl className="detail-list"><div><dt>Kesimde son banka kaydı</dt><dd>{report.ledger.latestBank ? dateLabel(report.ledger.latestBank) : "—"}</dd></div><div><dt>Tampon</dt><dd>{amount(settings.floor)}</dd></div><div><dt>Planlı çıkış</dt><dd>{amount(totals.out)}</dd></div><div><dt>Normal / stres beklenen giriş</dt><dd>{amount(tracks.base.expectedIn)} / {amount(tracks.stress.expectedIn)}</dd></div></dl>
          {report.ledger.futureBankRows > 0 && <p>Kesim sonrasındaki {number(report.ledger.futureBankRows)} banka kaydı bu eski kesime katılmadı.</p>}
          {tracks.stress.firstBelow && <button type="button" className="text-link" onClick={() => setSelected(tracks.stress.firstBelow)}>İlk tampon altı günü aç</button>}
        </aside>
      </div>
      <p className="ledger-table-note">Gün sonu varsayımıdır; gün içi ödeme sırası, eksik borçlar ve hesaba henüz geçmemiş tahsilatlar için güvence vermez.</p>
    </section>
    <PurchaseCard report={report} workspace={workspace} />
    <section className="panel studio-table cash-table">
      <SectionTitle title="Takvim ve satır dayanağı" caption={`${totals.blocked} satır hesap dışında · ${totals.outside} ufuk dışında · ${totals.overduePayments} açık ödeme ilk güne taşındı`} />
      <div className="studio-table-tools cash-table-tools">
        <div className="segmented" aria-label="Nakit raporu görünümü"><button aria-pressed={tab === "days"} type="button" onClick={() => switchTab("days")}><CalendarClock size={14} /> Günler</button><button aria-pressed={tab === "lines"} type="button" onClick={() => switchTab("lines")}><ReceiptText size={14} /> Satır dayanakları</button></div>
        <label className="field-label"><span>Görünüm filtresi</span><select aria-label="Görünüm filtresi" className="ledger-select" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }}><option value="all">Tümü</option>{tab === "days" ? <option value="risk">Streste tampon altı</option> : <option value="review">Yalnız uyarılar</option>}</select></label>
      </div>
      {!pageOf.count ? <EmptyState title="Bu görünümde kayıt yok" text="Başka bir filtre seçin veya vade dosyası ekleyin." icon={CalendarClock} /> : tab === "days" ?
        <div className="table-scroll pin-first" role="region" tabIndex={0} aria-label="Günlük nakit tablosu"><table><thead><tr><th>Gün</th><th className="table-right">Normal giriş</th><th className="table-right">Stres girişi</th><th className="table-right">Çıkış</th><th className="table-right">Normal bakiye</th><th className="table-right">Stres bakiyesi</th></tr></thead>
          <tbody>{(pageOf.items as BalanceDay[]).map((d) => <tr key={d.date}><td><button type="button" className="product-link" aria-label={`${d.date} nakit dayanağı`} onClick={() => setSelected(d.date)}>{dateLabel(d.date, true)}</button></td>
            <td className="table-right">{amount(d.committed + d.baseExpected)}</td><td className="table-right">{amount(d.committed + d.stressExpected)}</td><td className="table-right">{amount(d.out)}</td>
            <td className={`table-right ${d.baseBalance < settings.floor ? "negative-text" : ""}`}>{amount(d.baseBalance)}</td><td className={`table-right ${d.stressBalance < settings.floor ? "negative-text" : ""}`}>{amount(d.stressBalance)}</td></tr>)}</tbody></table></div> :
        <div className="cash-decisions">{(pageOf.items as CashDecision[]).map((row) => <Decision key={row.line.id} row={row} report={report} workspace={workspace} />)}</div>}
      <Pages result={pageOf} onPage={setPage} label={tab === "days" ? "Nakit günleri" : "Takvim kayıtları"} />
    </section>
    <section className="panel cash-exposure">
      <SectionTitle title="Takvime girmeyen açık ekstre" caption={`${amount(report.exposure.unscheduled)} · ${number(report.exposure.count)} hakedişin açık ekstresi için yeterli ileri vade yok`} />
      {report.exposure.examples.length > 0 && <ul className="studio-simple-list">{report.exposure.examples.map((e) => <li key={`${e.channel}:${e.batch}`}><span><strong>{e.batch}</strong><small>{e.channel} · {amount(e.undated)} tarihsiz kalan</small></span><TextLink href={payoutHref(report, e, workspace)}>Hakedişi aç</TextLink></li>)}</ul>}
      <p className="ledger-table-note">Toplam pozitif, banka ile kapanmamış ekstreden hesaplanır; vade olmadan bakiyeye eklenmez. Ekstresi olmayan veya banka neti negatif hakediş için tahsilat tutarı varsayılmaz. {report.exposure.count > report.exposure.examples.length && "En yüksek 20 tutar listelenir."}</p>
    </section>
    {day && <DayDrawer day={day} report={report} workspace={workspace} onClose={() => setSelected(null)} />}
  </>;
}
