"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowLeft, BookOpenCheck, CalendarClock, CalendarPlus, CheckCircle2, ClipboardCheck, Download, Fingerprint, FlaskConical, History, MessageSquarePlus, Play, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { dateLabel, number, percent } from "@/lib/commerce";
import { decisionHref, skuEvidenceHref, type DecisionBoundary } from "@/lib/decision/location";
import { priceChoices, priceFields, type PricePlan } from "@/lib/decision/price";
import { trialCsv, trialIcs } from "@/lib/trials/export";
import { trialHref } from "@/lib/trials/location";
import { trialLimits, type Measurement, type RecordedSku, type TrialAction, type TrialDetail } from "@/lib/trials/model";
import { comparisonInfo, trialActionLabel } from "@/lib/trials/presentation";
import { amount, LedgerErrorNote, signed } from "../ledger/common";
import { Dialog, SectionTitle, TextLink } from "../ui";
import { downloadBlob, useWorkspace } from "../workspace";
import { trialMoment, trialRange, TrialStatus } from "./board";
import { useTrialMutation } from "./mutation";

const actionCopy = {
  start: { title: "Kararı takibe al", action: "Takibi başlat", info: "Takvim açılır; başlangıç ve inceleme tarihleri değişmez. Bu işlem fiyatı uygulamaz.", hint: "Planın nasıl izleneceğini yazın.", Icon: Play },
  note: { title: "Karara not ekle", action: "Notu kaydet", info: "Not yeni bir revizyon olarak eklenir. Taban, fiyat varsayımı ve tarihler değişmez.", hint: "Örn. komisyon kaynağı kontrol edildi.", Icon: MessageSquarePlus },
  measure: { title: "Defter ölçümünü sabitle", action: "Sonucu sabitle", info: "Görünen defter sürümü ve kayıtlı sonuç, karar geçmişinde kalır. Daha sonraki aktarımlar bu sonucu değiştirmez.", hint: "Kapsamda neyi doğruladığınızı veya neyin eksik kaldığını yazın.", Icon: ClipboardCheck },
  cancel: { title: "Karar takibini iptal et", action: "İptali kaydet", info: "Kayıt kapanır ve takvimden çıkar. Varsayım ve geçmiş korunur. Kayıt yeniden açılamaz.", hint: "İptal nedenini yazın.", Icon: XCircle },
};
function ActionDialog({ action, detail, workspace, onClose, onRefresh }: { action: TrialAction; detail: TrialDetail; workspace: string; onClose: () => void; onRefresh: () => void }) {
  const [note, setNote] = useState(""), [confirmed, setConfirmed] = useState(false);
  const { busy, error, submit } = useTrialMutation(workspace);
  const { setToast } = useWorkspace();
  const copy = actionCopy[action];
  const measurement = action === "measure" && detail.review?.state === "ready" ? detail.review.preview : null;
  function act(e: FormEvent) {
    e.preventDefault();
    if (action === "measure" && (!measurement || !confirmed)) return;
    void submit({ action, trial: detail.record.id, revision: detail.revision, note, ...(measurement ? { expectedVersion: measurement.version, confirmCoverage: true } : {}) }, ({ replay }) => {
      setToast(replay ? "İşlem zaten kayıtlı." : `${trialActionLabel[action]}. Finans defteri değişmedi.`);
      onRefresh();
    });
  }
  return <Dialog title={copy.title} description={copy.info} icon={copy.Icon} onClose={() => { if (!busy) onClose(); }}>
    <form className="trial-form" onSubmit={act}>
      {measurement && <div className="trial-form-window"><Fingerprint size={18} /><div><strong>Defter v{measurement.version} · {comparisonInfo[measurement.comparison].name}</strong>
        <span>Takip {trialRange(detail.record.window)} · {detail.record.basis.channel}</span>
        <span>Son kanal kaydı {dateLabel(measurement.sourceThrough, true)}. Bu tarih tüm kayıtların geldiğini kanıtlamaz.</span></div></div>}
      <fieldset disabled={busy}>
        <label className="field-label"><span>İşlem notu</span><textarea className="ledger-select" rows={4} maxLength={600} minLength={4} required data-dialog-autofocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={copy.hint} /></label>
        {measurement && <label className="trial-confirm"><input type="checkbox" checked={confirmed} required onChange={(e) => setConfirmed(e.target.checked)} /><span>Dönem ve kanal kayıtlarını inceledim. Bu sonuç yalnız kayıtlı verileri gösterir; fiyatın etkisini kanıtlamaz.</span></label>}
      </fieldset>
      {error && <LedgerErrorNote>{error.message}</LedgerErrorNote>}
      <div className="trial-actions">{error?.conflict ? <button type="button" className="button button-primary" onClick={onRefresh}><RefreshCw size={15} /> Kaydı yeniden oku</button>
        : <button type="submit" className="button button-primary" disabled={busy || (action === "measure" && !confirmed)}><copy.Icon size={16} /> {busy ? "Kaydediliyor…" : copy.action}</button>}
        <button type="button" className="button button-neutral" disabled={busy} onClick={onClose}>Vazgeç</button></div>
    </form>
  </Dialog>;
}

function Fact({ title, version, stats, path, empty }: { title: string; version?: number; stats: RecordedSku | null; path?: string; empty?: string }) {
  return <div className="trial-fact" aria-label={title}><div className="trial-fact-top"><h3>{title}</h3>{version && <span className="badge badge-neutral">Defter v{version}</span>}</div>
    <strong className={`trial-money${(stats?.result ?? 0) < 0 ? " negative-text" : ""}`}>{amount(stats?.result ?? null)}</strong>
    <small>{stats ? stats.missingCost ? "Parçalı kayıtlı sonuç" : "Kayıtlı ürün sonucu" : empty ?? "Bu SKU için hareket yok"}</small>
    {stats && <dl className="detail-list">
      <div><dt>Net satış tutarı</dt><dd>{amount(stats.netSales)}</dd></div>
      <div><dt>Satılan / net iade adedi</dt><dd>{number(stats.sold)} / {number(stats.returned)}</dd></div>
      <div><dt>İndirim sonrası ortalama</dt><dd>{amount(stats.meanPrice)}</dd></div>
      <div><dt>Maliyet kayıtlı / etkilenen kalem</dt><dd>{number(stats.costed)} / {number(stats.costed + stats.missingCost)}</dd></div>
      <div><dt>Kayıt hareketi</dt><dd>{number(stats.movements)}</dd></div>
    </dl>}
    {path && <TextLink href={path}>{title} dayanağını aç</TextLink>}
  </div>;
}

function Outcome({ detail, boundary, onMeasure }: { detail: TrialDetail; boundary: DecisionBoundary; onMeasure?: () => void }) {
  const { record: r, status, events, review } = detail;
  const frozen = events.find((e) => e.action === "measure")?.measurement;
  const measurement = frozen ?? (review?.state === "ready" ? review.preview : null);
  const cmp = measurement ? comparisonInfo[measurement.comparison] : null;
  const coverage = review?.state === "source_short" ? `Defter v${review.version} · ${review.through ? `son kanal kaydı ${dateLabel(review.through, true)}` : "bu kanalda kâr kaydı yok"}. Takip kesimine kadar kaynak kaydı gerekli.` : "";
  const reason = status === "cancelled" ? "Takip iptal edildi" : status === "draft" ? "Takip başlatılmadı" : coverage ? "Kaynak kesimi yetersiz" : "Dönem henüz kapanmadı";
  return <section className="panel trial-outcome" aria-label="Kayıtlı dönem ölçümü">
    <SectionTitle title="Kayıtlı dönem ölçümü" caption="Yalnız defter hareketleri karşılaştırılır. Fiyat modeli bu farka dahil edilmez.">
      <span className={`badge badge-${frozen ? "green" : measurement ? "blue" : "neutral"}`}>{frozen ? "SABİT SONUÇ" : measurement ? "ÖN İZLEME" : "YALNIZ TABAN"}</span></SectionTitle>
    <div className="trial-facts">
      <Fact title="Taban" version={r.basis.version} stats={r.baseline} path={skuEvidenceHref(r.basis, boundary, r.basis)} />
      <Fact title="Takip" version={measurement?.version} stats={measurement?.result ?? null} empty={measurement ? undefined : reason}
        path={measurement?.result ? skuEvidenceHref({ version: measurement.version, ...r.window, channel: r.basis.channel }, boundary, r.basis) : undefined} />
    </div>
    {measurement && cmp ? <div className={`trial-comparison trial-comparison-${measurement.comparison === "observed" ? "ok" : "warn"}`} data-comparison={measurement.comparison}>
      <div><div className="trial-comparison-title">{measurement.comparison === "observed" ? <CheckCircle2 size={17} /> : <ShieldAlert size={17} />}<strong>{cmp.name}</strong></div>
        <p>{cmp.note}</p><small>{frozen ? `${dateLabel(measurement.assessedOn, true)} tarihinde sabitlendi · ` : "Henüz kaydedilmedi · "}Son kanal kaydı: {dateLabel(measurement.sourceThrough, true)}. Kapsam garantisi değil.</small></div>
      <div className="trial-comparison-delta"><small>Takip − taban</small><strong className={(measurement.delta ?? 0) < 0 ? "negative-text" : ""}>{signed(measurement.delta)}</strong></div>
      {onMeasure && !frozen && <button className="button button-primary" type="button" onClick={onMeasure}><ClipboardCheck size={16} /> Ölçümü sabitle</button>}
    </div> : <div className="trial-pending"><CalendarClock size={19} /><div><strong>{reason}</strong><p>{coverage || (status === "cancelled" ? "Arşivde yalnız sabit taban ve karar geçmişi durur." : status === "draft" ? "Ölçüm kontrolü, ayrı bir işlemle takibe aldıktan sonra açılır." : `Karşılaştırma en erken ${dateLabel(r.window.review, true)} tarihinde hazırlanır.`)}</p>
      {coverage && !boundary.demo && <TextLink href="/finans-defteri">Kanal kaynağını incele</TextLink>}</div></div>}
    <p className="card-note">İşlem tarihi esas alınır; eski satış iadesi takip döneminde çıkabilir. Ürüne atanmayan gider, banka ve rezerv/mahsup dahil değildir. Satış yoksa ortalama görünmez.</p>
  </section>;
}

function Assumptions({ detail }: { detail: TrialDetail }) {
  const { record: { plan, model } } = detail;
  const selected = model[plan.choice]!;
  return <section className="panel trial-model" aria-label="Sabit fiyat varsayımları">
    <SectionTitle title={`Sabit fiyat varsayımı · Plan ${plan.choice.toUpperCase()}`} caption={`A/B girdileri ve model çıktısı kaydedildiği haliyle · ${plan.rules}`}><span className="badge badge-blue"><FlaskConical size={14} /> GERÇEKLEŞEN DEĞİL</span></SectionTitle>
    <div className="trial-volumes">{priceChoices.map((v) => <div key={v} data-volume={v}>
      <small>{v === "low" ? "Düşük" : v === "base" ? "Baz" : "Yüksek"} · {number(selected.quantities[v].units)} adet</small><strong>{signed(selected.quantities[v].earnings)}</strong>
    </div>)}</div>
    <details className="trial-plan-terms"><summary>Kaydedilen girdiler ve eşikler</summary>
      <p>Hedef {amount(plan.input.volumes.goal)}{model.delta !== null && <> · Baz adette B − A modeli {signed(model.delta)}</>}. Hacimler tahmin değil, varsayımdır.</p>
      <div className="trial-model-grid">{(["a", "b"] as const).map((key) => {
        const input = plan.input[key], projection = model[key];
        if (!input || !projection) return null;
        const price = (threshold: typeof projection.targetPrice) => threshold.value === null ? "Ulaşılamaz" : `${amount(threshold.value)}${threshold.outside ? " (sınır dışı)" : ""}`;
        const units = (threshold: typeof projection.targetUnits) => threshold.value === null ? "Ulaşılamaz" : `${number(threshold.value)}${threshold.outside ? " (sınır dışı)" : ""}`;
        return <div className="trial-plan-card" key={key}><h3>Plan {key.toUpperCase()}{key === plan.choice ? " · seçili" : ""}</h3><dl className="detail-list">
          {(Object.keys(priceFields) as (keyof PricePlan)[]).map((field) => <div key={field}><dt>{priceFields[field].label}</dt><dd>{priceFields[field].kind === "rate" ? percent(input[field] / 100) : amount(input[field])}</dd></div>)}
          <div><dt>Baz model sonucu</dt><dd>{signed(projection.quantities.base.earnings)}</dd></div>
          <div><dt>Başabaş fiyatı / adet eşiği</dt><dd>{price(projection.breakEvenPrice)} / {units(projection.breakEvenUnits)}</dd></div>
          <div><dt>Hedef fiyatı / adet eşiği</dt><dd>{price(projection.targetPrice)} / {units(projection.targetUnits)}</dd></div>
        </dl></div>;
      })}</div>
    </details>
  </section>;
}

export function RecordView({ detail, boundary, onRefresh }: { detail: TrialDetail; boundary: DecisionBoundary; onRefresh: () => void }) {
  const { record: r, asOf, status, revision, events } = detail;
  const { workspace } = boundary;
  const [command, setCommand] = useState<TrialAction | null>(null);
  const open = status === "draft" || status === "tracking", more = revision < trialLimits.revisions - 1;
  const saveCSV = () => downloadBlob(`meridian-karar-${r.basis.sku}-r${revision}.csv`, new Blob([trialCsv(detail, boundary)], { type: "text/csv;charset=utf-8" }));
  const saveICS = () => downloadBlob(`meridian-inceleme-${r.window.review}-${r.basis.sku}.ics`, new Blob([trialIcs(detail, !!boundary.demo)], { type: "text/calendar;charset=utf-8" }));
  return <>
    <div className="trial-back"><Link prefetch={false} className="text-link" href={trialHref(boundary)}><ArrowLeft size={15} /> Tüm kararlar</Link><span>{boundary.demo ? "SENTETİK KAYIT" : "ÖZEL KAYIT"} · {r.rules}</span></div>
    <section className="panel trial-record" aria-label="Karar özeti"><div className="trial-record-hero">
      <div><span className="trial-kicker"><BookOpenCheck size={16} /> {r.basis.sku} · {r.basis.channel}</span><h2>{r.title}</h2><p>{r.product} · Revizyon {number(revision)}</p></div>
      <TrialStatus status={status} asOf={asOf} window={r.window} /></div>
      <div className="trial-hypothesis"><strong>Karar hipotezi</strong><p>{r.hypothesis}</p></div>
      <div className="trial-dates" aria-label="Sabit karar tarihleri">
        <div><small>01 / TABAN · v{r.basis.version}</small><strong>{trialRange(r.basis)}</strong><TextLink href={decisionHref({ ...boundary, scope: r.basis, focus: r.basis })}>Ürün kesimini aç</TextLink></div>
        <div><small>02 / TAKİP · {number(r.window.days)} GÜN</small><strong>{trialRange(r.window)}</strong><span>Eşit uzunluk · kesim dahil</span></div>
        <div><small>03 / İNCELEME</small><strong><time dateTime={r.window.review}>{dateLabel(r.window.review, true)}</time></strong><span>İstanbul günü · {dateLabel(asOf)}</span></div>
      </div>
      <div className="trial-actions trial-record-actions">
        {workspace && status === "draft" && more && <button type="button" className="button button-primary" onClick={() => setCommand("start")}><Play size={15} /> Takibe al</button>}
        {workspace && open && more && <button type="button" className="button button-neutral" onClick={() => setCommand("note")}><MessageSquarePlus size={15} /> Not ekle</button>}
        {workspace && open && <button type="button" className="button button-neutral" onClick={() => setCommand("cancel")}><XCircle size={15} /> Takibi iptal et</button>}
        {workspace && status === "tracking" && <button type="button" className="button button-neutral" onClick={onRefresh}><RefreshCw size={15} /> Dayanağı güncelle</button>}
        <button type="button" className="button button-neutral" onClick={saveCSV}><Download size={15} /> Karar raporu CSV</button>
        {status === "tracking" && <button type="button" className="button button-neutral" onClick={saveICS}><CalendarPlus size={16} /> İnceleme .ics</button>}
      </div>
      <p className="card-note">{workspace && open && !more ? "Son revizyon sonuç veya iptal için ayrıldı. " : ""}{status === "tracking" ? "Takvim dosyası yereldir. Değişiklik veya iptal takvim uygulamasına otomatik yansımaz. " : ""}Mağazaya fiyat veya sipariş gönderilmez.</p>
    </section>
    <Outcome detail={detail} boundary={boundary} onMeasure={workspace && status === "tracking" && detail.review?.state === "ready" ? () => setCommand("measure") : undefined} />
    <Assumptions detail={detail} />
    <section className="panel trial-journal" aria-label="Karar geçmişi">
      <SectionTitle title="Karar geçmişi" caption={`${number(events.length)} hareket · Yeni hareket eklenir, eski not değiştirilmez.`}><span className="trial-icon"><History size={19} /></span></SectionTitle>
      <ol>{events.map((event) => <li key={event.revision}>
        <span className="trial-rev">R{event.revision}</span><div><strong>{trialActionLabel[event.action]}</strong><time dateTime={event.at}>{trialMoment(event.at)}{event.measurement && ` · Defter v${event.measurement.version}`}</time><p>{event.note}</p></div>
      </li>)}</ol>
    </section>
    {workspace && command && <ActionDialog action={command} detail={detail} workspace={workspace} onClose={() => setCommand(null)} onRefresh={onRefresh} />}
  </>;
}
