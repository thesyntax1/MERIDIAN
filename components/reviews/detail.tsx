"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, BookOpenCheck, Clock3, FileCheck2, GitCompareArrows, History, LockKeyhole, RefreshCw } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { checkLabels, checkStates } from "@/lib/control/close";
import { controlHref } from "@/lib/control/query";
import type { DecisionBoundary } from "@/lib/decision/location";
import { decisionTime } from "@/lib/ops/presentation";
import { reviewHref, reviewParams } from "@/lib/reviews/location";
import { reviewRules, type ReviewBasis, type ReviewComparison, type ReviewDetail } from "@/lib/reviews/model";
import { reviewActionLabel, reviewStateLabel, reviewTone } from "@/lib/reviews/presentation";
import { rangeLabel } from "../analysis/common";
import { Badge, cash, ControlSources, delta, ScopeNotice, shown, ValuePairs } from "../control/common";
import { SectionTitle, TextLink } from "../ui";
import { ReviewDownload } from "./download";
import { ReviewActions, type OnSaved } from "./forms";

export function ReviewHero({ label, title, note, metric, value, children }: { label: string; title: string; note: string; metric: string; value: ReactNode; children?: ReactNode }) {
  return <section className="review-hero" aria-label={title}><div><span className="control-kicker"><FileCheck2 size={18} /> {label}</span><h2>{title}</h2><p>{note}</p>{children}</div>
    <div className="review-hero-stat"><small>{metric}</small><strong>{value}</strong></div></section>;
}
export function BasisCard({ basis, boundary, title = "Sabit defter dayanağı" }: { basis: ReviewBasis; boundary: DecisionBoundary; title?: string }) {
  const target = controlHref("close", boundary, { scope: basis.scope });
  return <section className="panel control-panel review-basis" aria-label={title}><SectionTitle title={title} caption={`Defter v${basis.scope.version} · ${rangeLabel(basis.scope)} · ${basis.scope.channel === "all" ? "Tüm kanallar" : basis.scope.channel}`}><LockKeyhole size={17} /></SectionTitle>
    <div className="control-pad"><ValuePairs values={[["Kayıtlı sonuç", cash(basis.result)], ["Döneme işlenen banka", cash(basis.bank)], ["İnceleme isteyen hakediş", `${number(basis.batchesToReview)} / ${number(basis.batches)}`]]} /></div>
    <ul className="review-checks">{basis.checks.map((c) => <li key={c.key}><span><strong>{checkLabels[c.key]}</strong><small>{checkStates[c.state]}</small></span><Badge tone={c.state === "review" ? "amber" : c.state === "unknown" ? "neutral" : "green"}>{shown(c.count)}{c.amount !== null ? ` · ${cash(c.amount)}` : ""}</Badge></li>)}</ul>
    <div className="review-links"><TextLink href={target}>Bu kesimi Kapanış Kontrolü’nde aç</TextLink>
      {basis.priority && <TextLink href={`${controlHref("close", boundary, { scope: basis.scope, batch: basis.priority })}#kontrol-dayanak`}>Öncelikli hakediş dayanağı</TextLink>}</div>
    <p className="review-fingerprint" title={basis.digest}><BookOpenCheck size={15} /> {number(basis.evidenceCount)} ilgili kayıt · {basis.control} · parmak izi <code>{basis.digest.slice(0, 12)}</code></p>
  </section>;
}
const compareNotes = {
  same: ["Sabit sürüm güncel", "Bu tarih ve kanalda okunan defter sürümü, dosyaya sabitlenenle aynı."],
  unrelated: ["Sürüm ilerledi, dayanak aynı", "Yeni aktarım bu dönem ve kanalın ilgili kayıtlarını değiştirmedi. Sürüm artışı tek başına yeniden inceleme gerektirmez."],
  changed: ["İlgili dayanak değişti", "Aynı tarih ve kanal yeniden okundu. İlgili kayıtlarda fark var; eski dayanak kalır. Tamamlamadan önce yeni dayanağı inceleyin."],
} as const;
function LiveComparison({ comparison: c, detail, boundary }: { comparison: ReviewComparison; detail: ReviewDetail; boundary: DecisionBoundary }) {
  const { basis: base, entry } = detail;
  const [title, note] = compareNotes[c.state];
  const change = (a: number | null, b: number | null) => a === b && a === null ? shown(null) : a === null || b === null ? `${a === null ? "Kayıt yok" : cash(a)} → ${b === null ? "Kayıt yok" : cash(b)}` : delta(b - a);
  return <section className="panel control-panel review-compare" aria-label="Aynı dönemin güncel okuması"><SectionTitle title="Aynı dönemin güncel okuması" caption={`Defter v${base.scope.version} → v${c.current.scope.version} · tarih ve kanal değişmedi`}><GitCompareArrows size={19} /></SectionTitle>
    <div className="review-compare-alert" data-change={c.state}><Badge tone={c.state === "changed" ? "amber" : "blue"}>{title}</Badge><p>{note}</p></div>
    <div className="control-pad"><ValuePairs values={[["Kayıtlı sonuç farkı", change(base.result, c.current.result)], ["Döneme işlenen banka farkı", change(base.bank, c.current.bank)],
      ["Maliyet dayanağı olmayan kalem", `${number(base.costsMissing)} → ${number(c.current.costsMissing)}`], ["İlgili kayıt kapsamı", `${number(base.evidenceCount)} → ${number(c.current.evidenceCount)}`]]} /></div>
    <div className="review-links">{c.state !== "same" && <TextLink href={reviewHref(boundary, { id: entry.id, revision: entry.revision, target: { version: c.current.scope.version } })}>Dayanak farkını aç</TextLink>}
      <TextLink href={controlHref("close", boundary, { scope: c.current.scope })}>Güncel kesimi Kapanış Kontrolü’nde aç</TextLink></div>
    {c.added > 0 && <><div className="control-proof-heading"><BookOpenCheck size={16} /><h3>Sonradan aktarılan ilgili kayıtlar</h3><small>{number(c.sources.length)} / {number(c.added)}</small></div>
      <ControlSources records={c.sources} scope={c.current.scope} boundary={boundary} />{c.added > c.sources.length && <ScopeNotice>İlk {number(c.sources.length)} yeni kayıt gösteriliyor. Tam liste için dayanak farkını açın.</ScopeNotice>}</>}
    <ScopeNotice>Banka kâr değildir; eksik tutar sıfır sayılmaz. Önceki tarihli dayanak satırının tutarı dönem sonucuna girmeyebilir.</ScopeNotice>
  </section>;
}
export function DetailView({ detail, boundary, saved, reload }: { detail: ReviewDetail; boundary: DecisionBoundary; saved: OnSaved; reload: () => void }) {
  const { entry, basis, comparison, pinned, events } = detail;
  const priorBasis = events.filter((e) => e.basis)[1]?.revision;
  const file = `meridian-kontrol-dosyasi-${boundary.demo ? "ornek-" : ""}${entry.id.slice(0, 8)}-r${entry.revision}.csv`;
  return <>
    <ReviewHero label={`${pinned ? "SABİT REVİZYON" : "DÖNEM İNCELEMESİ"} · r${entry.revision}`} title={entry.title} note={`${rangeLabel(entry.period)} · ${entry.period.channel === "all" ? "Tüm kanallar" : entry.period.channel}. Bu dosya dönemi kapatmaz; inceleme geçmişini saklar.`}
      metric="Dosya durumu" value={reviewStateLabel[entry.state]}>
      <a className="control-hero-link" href="#inceleme-gecmisi">İnceleme geçmişine git <ArrowRight size={15} /></a>
    </ReviewHero>
    <section className="panel review-detail-bar" aria-label="Dosya kapsamı ve dışa aktarım">
      <div><Clock3 size={17} /><span><strong>{entry.due ? `Takip: ${dateLabel(entry.due, true)}` : "Açık takip günü yok"}</strong><small>Defter v{entry.version} · {reviewRules}</small></span></div>
      <div className="review-tools">{pinned ? <TextLink href={reviewHref(boundary, { id: entry.id })}>Güncel dosyayı aç</TextLink> : <>
        <button type="button" className="text-link" onClick={reload}><RefreshCw size={15} /> Dosyayı yenile</button>
        <TextLink href={reviewHref(boundary, { id: entry.id, revision: entry.revision })}>Revizyonu sabitle</TextLink></>}
      {priorBasis && <TextLink href={reviewHref(boundary, { id: entry.id, revision: priorBasis, target: { revision: entry.revision } })}>Önceki dayanakla karşılaştır</TextLink>}
      <ReviewDownload key={`${entry.id}:${entry.revision}`} params={reviewParams(entry)} filename={file} label={`Dosya CSV · r${entry.revision}`} boundary={boundary} /></div>
    </section>
    <div className={`review-split${!comparison ? " review-split-single" : ""}`}><BasisCard basis={basis} boundary={boundary} />{comparison && <LiveComparison comparison={comparison} detail={detail} boundary={boundary} />}</div>
    {!pinned && boundary.workspace && <ReviewActions key={`${entry.id}:${entry.revision}:${comparison?.fingerprint}`} detail={detail} workspace={boundary.workspace} saved={saved} reload={reload} />}
    <section id="inceleme-gecmisi" tabIndex={-1} className="panel control-panel control-jump" aria-label="İnceleme geçmişi"><SectionTitle title="İnceleme geçmişi" caption="Yeni hareketler alttaki kayıtların üzerine yazmaz. Tarih ve saat TSİ."><History size={18} /></SectionTitle>
      <ol className="review-history">{events.map((e, index) => {
        const prior = e.action === "rebase" ? events.slice(index + 1).find((old) => old.basis)?.revision : undefined;
        return <li key={e.revision}><Link href={reviewHref(boundary, { id: entry.id, revision: e.revision })} prefetch={false} aria-label={`Revizyon ${e.revision} dayanağını aç`}>r{e.revision}</Link>
        <div><strong>{reviewActionLabel[e.action]}</strong><p>{e.note}</p><small><time dateTime={e.at}>{decisionTime.format(new Date(e.at))}</time> · {boundary.demo ? "Örnek hesap" : `Hesap ${e.actor.slice(0,8)}`} · Defter v{e.version}{e.checkedVersion !== null && ` · Tamamlamada okunan v${e.checkedVersion}`}{e.due && ` · Takip ${dateLabel(e.due, true)}`}</small>
          {prior && <TextLink href={reviewHref(boundary, { id: entry.id, revision: prior, target: { revision: e.revision } })}>r{prior} → r{e.revision} dayanak farkı</TextLink>}</div>
        <Badge tone={reviewTone[e.state]}>{reviewStateLabel[e.state]}</Badge></li>; })}</ol>
    </section>
  </>;
}
