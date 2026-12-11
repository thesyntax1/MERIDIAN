"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowRight, ArrowRightLeft, BookOpenCheck, GitCompareArrows, ListChecks, LockKeyhole } from "lucide-react";
import { number } from "@/lib/commerce";
import { checkLabels, checkStates, type CloseCheck } from "@/lib/control/close";
import type { DecisionBoundary } from "@/lib/decision/location";
import type { EvidenceRole } from "@/lib/reviews/basis";
import type { DifferenceMeasure, ReviewDifference } from "@/lib/reviews/difference";
import { changeFilters, differenceFilename, differenceSourceAnchor, reviewEvidenceHref, reviewHref, reviewParams, type ChangeFilter, type DifferenceLocation } from "@/lib/reviews/location";
import type { ReviewBasis } from "@/lib/reviews/model";
import { packetHref } from "@/lib/reviews/packet-location";
import { rangeLabel } from "../analysis/common";
import { Badge, cash, ControlSources, delta, ScopeNotice, shown } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle, TextLink } from "../ui";
import { ReviewHero } from "./detail";
import { ReviewDownload } from "./download";

const labels: Record<ChangeFilter, string> = { all: "Tüm ilgili kayıtlar", imported: "Yeni aktarılan", context: "Eski bağlam" };
const reasons: Record<EvidenceRole, string> = {
  period: "Hareketin işlem tarihi seçili dönemin içinde.", sale_anchor: "Dönem hareketine bağlı özgün satış kaydı.", reversal_anchor: "Dönemde ters çevrilen özgün iade kaydı.",
  batch_line: "Döneme giren hakedişin önceki tarihli dağıtım, ekstre veya banka satırı.", batch_source: "Döneme giren hakedişin bağlı kaynak veya ters kayıt bağlamı.",
  cost_coverage: "Dönemin kâr hareketine bağlı satışın önceki maliyet dayanağı.",
};
const measures: Record<DifferenceMeasure["key"], string> = { result: "Kayıtlı sonuç", bank: "Döneme işlenen banka", costs: "Maliyet dayanağı eksik kalem", batches: "Döneme giren hakediş",
  batchReview: "İnceleme isteyen hakediş", open: "Dağıtımı açık kaynak", openCredits: "Açık artı bakiye", openDebits: "Açık eksi bakiye · büyüklük" };
const stateText = {
  same: ["Aynı defter sürümü", "Sabitlenen dayanak ve karşılaştırma aynı defter sürümünü kullanıyor. Kayıt değişikliği yok."],
  unrelated: ["Sürüm ilerledi, dayanak aynı", "Yeni aktarım bu sabit dönemin ve kanalın dayanak kayıtlarına ekleme yapmadı."],
  changed: ["İlgili dayanak genişledi", "Yeni aktarımlarla gelen kayıtları ve bu aktarımlara bağlı olarak kapsama giren eski kayıtları aşağıda ayrı okuyun."],
} as const;
const value = (n: number | null, unit: DifferenceMeasure["unit"]) => n === null ? "Kayıt yok" : unit === "try" ? cash(n) : number(n);
const variation = (n: number | null, unit: DifferenceMeasure["unit"]) => n === null ? "Hesaplanamaz" : unit === "try" ? delta(n) : n > 0 ? `+${number(n)}` : number(n);

function Cut({ basis, boundary, caption, side, dossier }: { basis: ReviewBasis; boundary: DecisionBoundary; caption: string; side: string; dossier?: { href: string; revision: number } }) {
  return <article className="review-cut-card"><small>{caption}</small><strong>Defter v{basis.scope.version}</strong>
    <p title={basis.digest}>{number(basis.evidenceCount)} ilgili kayıt · <code>{basis.digest.slice(0, 12)}</code></p>
    <div className="review-cut-links"><TextLink href={reviewEvidenceHref(boundary, basis.scope)}>{side} Kapanış kesimini aç</TextLink>{dossier && <TextLink href={dossier.href}>Dosya r{dossier.revision}</TextLink>}</div>
  </article>;
}
function Metric({ m }: { m: DifferenceMeasure }) {
  const changed = m.before !== m.after;
  return <article className="review-diff-metric" data-changed={changed}><h3>{measures[m.key]}</h3>
    <div><span><small>Önce</small><strong>{value(m.before, m.unit)}</strong></span><ArrowRight size={15} aria-hidden="true" /><span><small>Sonra</small><strong>{value(m.after, m.unit)}</strong></span></div>
    <p>{!changed && m.before === null ? "İki kesimde de gözlenmedi" : !changed ? "Değişmedi" : `Fark: ${variation(m.delta, m.unit)}`}</p>
  </article>;
}
function CheckPoint({ check, label }: { check: CloseCheck; label: string }) {
  return <span><small>{label} · {checkStates[check.state]}</small><strong>{shown(check.count)}{check.amount !== null ? ` · ${cash(check.amount)}` : ""}</strong></span>;
}
export function ReviewDifferenceView({ view, boundary, move }: { view: ReviewDifference; boundary: DecisionBoundary; move: (p: DifferenceLocation) => void }) {
  const { file, pins, basis, compared, counts, items, controls } = view;
  const archived = "revision" in pins.target ? pins.target.revision : null;
  const anchor = reviewHref(boundary, { id: file.id, revision: pins.revision }), target = archived !== null ? reviewHref(boundary, { id: file.id, revision: archived }) : undefined;
  const back = reviewHref(boundary, { id: file.id });
  const q = (change: ChangeFilter) => `${reviewHref(boundary, { ...pins, change, q: view.q })}#dayanak-fark-satirlari`;
  const download = { ...pins, change: view.change, q: view.q };
  const [status, note] = stateText[view.state], changedChecks = controls.filter((c) => c.changed).length;
  const records = items.items.map((record) => ({ ...record, annotation: { label: labels[record.change], tone: record.change === "imported" ? "amber" : "blue", reason: reasons[record.reason], anchor: differenceSourceAnchor(record.row.event),
    ...(record.batch ? { link: { href: reviewEvidenceHref(boundary, compared.scope, record.batch), label: `${record.batch.channel} ${record.batch.id} · Hakediş dayanağını aç` } } : {}) } }));
  return <>
    <ReviewHero label={archived !== null ? "DOSYA REVİZYONLARI" : "SABİT SÜRÜM KARŞILAŞTIRMASI"} title="Dayanak farkı"
      note={`${file.title} · ${rangeLabel(file.period)} · ${file.period.channel === "all" ? "Tüm kanallar" : file.period.channel}. Bu görünüm dosyayı, defteri veya ödeme kaydını değiştirmez.`}
      metric="Dayanağa eklenen ilgili kayıt" value={number(counts.all)}>
      <a className="control-hero-link" href="#dayanak-fark-satirlari">Fark kayıtlarına git <ArrowDown size={15} /></a>
    </ReviewHero>
    <section className="panel control-panel" aria-label="Sabit karşılaştırma kesimleri"><SectionTitle title="Sabit kesimler" caption="Tarih ve kanal aynı. Daha sonra gelen aktarımlar bu bağlantıyı değiştirmez."><LockKeyhole size={18} /></SectionTitle>
      <div className="review-cut-grid"><Cut basis={basis} boundary={boundary} caption={`Dosyadaki dayanak · r${pins.revision}`} side="Önceki" dossier={{ href: anchor, revision: pins.revision }} />
        <Cut basis={compared} boundary={boundary} caption={archived === null ? "Karşılaştırılan defter sürümü" : `Karşılaştırılan dosya dayanağı · r${archived}`} side="Sonraki" dossier={target && archived !== null ? { href: target, revision: archived } : undefined} /></div>
      <div className="review-compare-alert" data-change={view.state}><Badge tone={view.state === "changed" ? "amber" : "blue"}>{status}</Badge><p>{note}</p></div>
      <div className="review-links"><TextLink href={back}>Güncel dosyaya dön</TextLink>
        <TextLink href={packetHref(boundary, { version: compared.scope.version, pins: [{ id: file.id, revision: pins.revision }] })}>Bu farkı paketle</TextLink></div>
    </section>
    <section className="panel control-panel" aria-label="Önceki ve sonraki değerler"><SectionTitle title="Önceki ve sonraki değerler" caption="Banka kâr değildir. İki taraf da gözlenirse tutar farkı hesaplanır."><ArrowRightLeft size={18} /></SectionTitle>
      <div className="review-diff-metrics">{view.measures.map((m) => <Metric key={m.key} m={m} />)}</div>
      <ScopeNotice>Toplamlar değişmese de dayanak satırı eklenmiş olabilir. Buradaki farklar ödeme, tahsilat veya onay değildir.</ScopeNotice>
    </section>
    <section className="panel control-panel control-jump" id="dayanak-fark-satirlari" tabIndex={-1} aria-label="Fark kayıtları"><SectionTitle title="Fark kayıtları" caption={`${number(items.count)} eşleşme · Sayaçlar arama ve sayfadan bağımsızdır.`}><BookOpenCheck size={18} /></SectionTitle>
      <div className="analysis-filters review-diff-filters" role="group" aria-label="Kayıt farkı türü">{changeFilters.map((k) => <Link key={k} href={q(k)} prefetch={false} scroll={false}
        aria-current={view.change === k ? "true" : undefined} aria-label={`${labels[k]} · ${number(counts[k])}`}><span>{labels[k]}</span><small>{number(counts[k])}</small></Link>)}</div>
      <p className="review-diff-explain"><strong>Yeni aktarılan:</strong> sabit sürümden sonra eklendi. <strong>Eski bağlam:</strong> defterde zaten vardı, şimdi bu dönemin dayanağına giriyor.</p>
      <DiffSearch key={view.q} value={view.q} set={(q) => move({ ...pins, change: view.change, q })} />
      <div className="review-links review-diff-export"><ReviewDownload key={JSON.stringify(download)} params={reviewParams(download)} filename={differenceFilename(pins, boundary)} label="Fark CSV indir" boundary={boundary} />
        <small>Seçili filtredeki tüm kayıtlar ve her iki kesimin değerleri. Sayfa numarası CSV’yi değiştirmez.</small></div>
      {items.count > 0 ? <ControlSources key={JSON.stringify([view.change, view.q, items.page])} records={records} scope={compared.scope} boundary={boundary} />
        : <EmptyState icon={GitCompareArrows} title={counts.all ? "Bu filtreyle fark kaydı yok" : "İlgili kayıt farkı yok"} text={counts.all ? "Aramayı temizleyin veya tüm ilgili kayıtları açın." : "İki sabit kesim aynı dayanak kayıtlarını kullanıyor."} />}
      <Pages result={items} label="Fark kaydı" onPage={(page) => move({ ...pins, change: view.change, q: view.q, page })} />
    </section>
    <section className="panel control-panel" aria-label="Yedi kontrolün karşılaştırması"><SectionTitle title="Yedi kontrolün karşılaştırması" caption={`${number(changedChecks)} kontrolde durum, sayı veya tutar değişti.`}><ListChecks size={18} /></SectionTitle>
      <ul className="review-diff-checks">{controls.map((c) => <li key={c.before.key} data-changed={c.changed}><div><strong>{checkLabels[c.before.key]}</strong>{c.changed && <Badge tone="amber">Değişti</Badge>}</div>
        <CheckPoint check={c.before} label="Önce" /><CheckPoint check={c.after} label="Sonra" /></li>)}</ul>
    </section>
  </>;
}
function DiffSearch({ value, set }: { value: string; set: (q: string) => void }) {
  const [q, setQ] = useState(value);
  function submit(e: FormEvent) { e.preventDefault(); set(q); }
  return <form className="analysis-search control-search review-diff-search" aria-label="Fark kayıtlarında ara" onSubmit={submit}>
    <label className="field-label"><span>Olay, kaynak veya hakediş ara</span><input type="search" className="ledger-select" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Örn. K-1116 veya banka dosyası" /></label>
    <button type="submit" className="button button-neutral">Farkı filtrele</button>
  </form>;
}
