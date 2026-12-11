"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Banknote, BookOpenCheck, CalendarDays, Check, ChevronRight, CircleHelp, FileDown, Layers3, ListChecks, TriangleAlert, Wallet } from "lucide-react";
import { dateLabel, number } from "@/lib/commerce";
import { checkLabels, checkStates, type CheckKey, type CloseBoard } from "@/lib/control/close";
import { controlFile, controlPath } from "@/lib/control/location";
import { closeMemo } from "@/lib/control/memo";
import { closeFilters, controlHref, type BatchAnchor, type CloseFilter } from "@/lib/control/query";
import { growthHref } from "@/lib/growth/query";
import { ledgerHref } from "@/lib/ledger/order-links";
import { reviewHref } from "@/lib/reviews/location";
import { radarHref } from "@/lib/reviews/radar-location";
import { eventLabels, issueLabels, statusInfo } from "@/lib/ledger/presentation";
import type { BatchSummary } from "@/lib/ledger/reconcile";
import { BatchBadge, Pages } from "../ledger/common";
import { SectionTitle, TextLink } from "../ui";
import { downloadBlob } from "../workspace";
import { Badge, Blank, cash, ControlHero, ControlSources, delta, ScopeNotice, shown, ValuePairs, type DeskProps } from "./common";

const filterLabels: Record<CloseFilter, string> = { all: "Tüm hakedişler", review: "İnceleme gereken", consistent: "Kayıtlı tutarlar eşit" };
export function CloseView({ board, boundary, move }: DeskProps & { board: CloseBoard }) {
  const { scope, batchCount, stages, profit, selected, priority, checks, allocation } = board;
  const review = batchCount - stages.consistent, n = number;
  function proofHref(batch: BatchAnchor) { return `${controlHref("close", boundary, { ...controlPath(board), batch, proofPage: 1 })}#kontrol-dayanak`; }
  const instructions: Record<CheckKey, { note: ReactNode; link?: ReactNode }> = {
    sales: { note: "Satış satırı görülmeyen kanal–gün. Veri yokluğu satışın sıfır olduğunu göstermez.", link: <TextLink href={controlHref("bridge", boundary, { scope })}>Satış köprüsü</TextLink> },
    cost: { note: "Dönem hareketine bağlanan satışların, kesime kadar defterde maliyet dayanağı olmayan kalemleri.", link: boundary.workspace ? <TextLink href={growthHref("costs", boundary, { scope })}>Dönem satışları maliyet kuyruğu</TextLink> : <TextLink href={controlHref("pulse", boundary, { scope })}>Maliyet nabzı</TextLink> },
    unassigned: { note: <>Satışa atanmamış kayıtlı gider. Net tutar: <strong>{cash(profit.eventCount ? board.unassigned : null)}</strong>.</>, link: <TextLink href={`${controlHref("expenses", boundary, { scope, link: "unassigned" })}#kontrol-liste`}>Atanmamış giderler</TextLink> },
    allocation: { note: "Dönem içinde oluşan, kesime kadar bakiyesi dağıtılmamış platform kaynakları.", link: <TextLink href="#kontrol-acik">Açık kaynakları gör</TextLink> },
    platform: { note: `${n(stages.platformDiff)} tutar farkı · ${n(stages.platformMissing)} eksik karşılaştırma dayanağı`, link: <TextLink href="#kontrol-liste">Hakedişleri incele</TextLink> },
    lines: { note: "Toplamlar eşit olsa bile, tutarı veya kaynak eşleşmesi açık ekstre satır grubu.", link: <TextLink href="#kontrol-liste">Satır farklarına git</TextLink> },
    bank: { note: `${n(stages.bankDiff)} tutar farkı · ${n(stages.bankMissing)} eksik karşılaştırma dayanağı`, link: <TextLink href="#kontrol-liste">Banka aşamasına git</TextLink> },
  };
  return <>
    <ControlHero tool="close" title={review ? "Kapanıştan önce farkı bulun." : batchCount ? "Kayıtlı hakedişler tutarlı." : "Hakediş dayanağı bekleniyor."}
      note="Dönemin kayıtlı sonucunu bankayla toplamayın. Dağıtım → ekstre ve ekstre → banka farklarını bağımsız okuyun. Bu masa dönem kapatmaz."
      label="İnceleme gereken hakediş" value={batchCount ? `${n(review)} / ${n(batchCount)}` : "—"} foot={batchCount ? `${n(stages.consistent)} hakedişte üç aşama ve kaynak satırları tutarlı.` : "Seçili döneme dokunan hakediş kaydı yok."}>
      <div className="control-hero-actions"><a className="control-hero-link" href="#kontrol-listesi">Kontrol listesine geç <ArrowRight size={15} /></a>
        <Link className="control-hero-link" prefetch={false} href={reviewHref(boundary, { scope })}>{boundary.workspace ? "Kesimi dosyaya al" : "Kesimi örnekte incele"} <ArrowRight size={15} /></Link>
        <Link className="control-hero-link" prefetch={false} href={radarHref(boundary)}>Takip radarı <ArrowRight size={15} /></Link></div>
    </ControlHero>
    <section className="panel control-panel" aria-label="Dönem kontrol özeti">
      <div className="control-summary">
        <article><Wallet size={17} /><small>Kayıtlı sonuç</small><strong>{cash(profit.result)}</strong><p>{profit.missingCostLines ? `${n(profit.missingCostLines)} satış kaleminde maliyet dayanağı eksik.` : "İşlem günündeki satış, iade ve giderler."}</p></article>
        <article><Banknote size={17} /><small>Döneme işlenen banka</small><strong>{cash(board.bankInPeriod)}</strong><p>Banka hareketi, satış veya kâr değildir.</p></article>
        <article><Layers3 size={17} /><small>Öncelikli hakediş</small><strong>{priority?.id ?? "—"}</strong><p>{priority ? `${priority.channel} · ${statusInfo[priority.status].title}` : "Bu kesimde inceleme gerektiren hakediş yok."}</p>{priority && <Link className="text-link" prefetch={false} scroll={false} href={proofHref(priority)}>Öncelikli dayanağı aç <ChevronRight size={14} /></Link>}</article>
      </div>
    </section>
    <div className="control-close-grid" id="kontrol-listesi" tabIndex={-1}>
      <section className="panel control-panel" aria-label="Dönem kontrol listesi"><SectionTitle title="Dönem kontrol listesi" caption="Her kontrol ayrı. Bir başlıktaki eşitlik diğerlerini doğrulamaz."><ListChecks size={19} /></SectionTitle>
        <ul className="control-checks">{checks.map((c) => {
          const Icon = c.state === "reading" ? Check : c.state === "review" ? TriangleAlert : CircleHelp;
          return <li key={c.key} data-state={c.state}><span className="control-state-icon"><Icon size={16} /></span><div><strong>{checkLabels[c.key]}</strong><small>{instructions[c.key].note}</small>{instructions[c.key].link}</div><div className="control-check-state"><span title={checkStates[c.state]}>{checkStates[c.state]}</span><strong>{shown(c.count)}</strong></div></li>;
        })}</ul>
      </section>
      <section className="panel control-panel control-side" aria-label="Kaynak kapsamı ve kontrol fişi"><SectionTitle title="Kaynak kapsamı" caption="Satış kaydı görülen kanal–günler"><CalendarDays size={19} /></SectionTitle>
        <div className="control-coverage"><strong>{n(board.foundDays)} / {n(board.foundDays + board.unknownDays)}</strong><p>Seçili gün × kanal gözlemi</p>
          {board.coverage.map((c) => <div className="control-coverage-row" key={c.channel}><div><span>{c.channel}</span><span>{n(c.observed)} / {n(c.possible)}</span></div><span aria-hidden="true"><i style={{ width: `${100 * c.observed / c.possible}%` }} /></span></div>)}
        </div>
        <div className="control-memo"><FileDown size={21} /><h3>Dönem kontrol fişi</h3><p>Yedi kontrolün durumunu, sabit kesimi ve banka ayrımını paylaşılabilir Markdown olarak alın.</p>
          <button className="button button-neutral button-compact" type="button" onClick={() => downloadBlob(controlFile("close", board, boundary, "md"), new Blob([closeMemo(board, boundary)], { type: "text/markdown;charset=utf-8" }))}><FileDown size={15} /> Kontrol fişini indir</button>
        </div>
      </section>
    </div>
    <section className="panel control-panel control-jump" id="kontrol-liste" tabIndex={-1} aria-label="Hakediş izleme listesi"><SectionTitle title="Hakediş izleme listesi" caption="Döneme dokunan hakedişler. Önceki hareketler bu kesime kadar bağlamda kalır."><Badge>{n(board.items.count)} kayıt</Badge></SectionTitle>
      <CloseSearch key={JSON.stringify([board.q, board.filter])} board={board} move={move} />
      {board.items.items.length ? <ul className="control-results control-batches">{board.items.items.map((r) => <li key={`${r.channel}:${r.id}`}>
        <Link scroll={false} prefetch={false} href={proofHref(r)} aria-label={`${r.channel} ${r.id} · Hakediş dayanağını aç`} aria-current={selected?.channel === r.channel && selected.id === r.id ? "true" : undefined}>
          <span className="control-result-name"><strong>{r.id}</strong><small>{r.channel} · Son hareket {dateLabel(r.lastDate)}</small></span>
          <span><small>Ekstre − dağıtım</small><strong className={(r.platformDelta ?? 0) < 0 ? "negative-text" : ""}>{delta(r.platformDelta)}</strong></span>
          <span><small>Banka − ekstre</small><strong className={(r.bankDelta ?? 0) < 0 ? "negative-text" : ""}>{delta(r.bankDelta)}</strong></span>
          <span className="control-result-state"><BatchBadge status={r.status} /></span><ChevronRight size={16} />
        </Link></li>)}</ul> : <Blank title={batchCount ? undefined : "Dönemde hakediş kaydı yok"} />}
      <Pages result={board.items} label="Hakediş listesi" onPage={(page) => move({ page }, "kontrol-liste")} />
    </section>
    {selected && <BatchProof board={board} item={selected} boundary={boundary} move={move} />}
    <section className="panel control-panel control-jump" id="kontrol-acik" tabIndex={-1} aria-label="Dağıtımı açık kaynaklar"><SectionTitle title="Dağıtımı açık kaynaklar" caption="Yalnız dönem içi kaynaklar · artı ve eksi bakiyeler mahsup edilmez"><Badge tone={allocation.count ? "amber" : "neutral"}>{n(allocation.count)} kayıt</Badge></SectionTitle>
      {allocation.count ? <><div className="control-pad"><ValuePairs values={[["Açık artı bakiye", cash(allocation.credits)], ["Açık eksi bakiye · büyüklük", cash(allocation.debits)]]} /></div>
        <ControlSources records={board.openItems.items} boundary={boundary} scope={scope} /><Pages result={board.openItems} label="Açık kaynak" onPage={(openPage) => move({ openPage }, "kontrol-acik")} />
      </> : <Blank title="Bu kesimde açık kaynak görünmüyor" text="Dönem içi hareketler ve kesime kadar yapılan dağıtımlar değerlendirilir. Kayıt olmaması dosyaların eksiksiz olduğunu göstermez." />}
      <ScopeNotice>Bu bakiye olası nakit dağıtım dayanağıdır; tahsil edilebilir alacak, banka girişi veya kâr değildir.</ScopeNotice>
    </section>
  </>;
}
function CloseSearch({ board, move }: { board: CloseBoard; move: DeskProps["move"] }) {
  const [q, setQ] = useState(board.q), [filter, setFilter] = useState(board.filter);
  function submit(e: FormEvent) { e.preventDefault(); move({ q, closeFilter: filter, page: 1, batch: null, proofPage: 1 }, "kontrol-liste"); }
  return <form className="analysis-search control-search" aria-label="Hakediş filtresi" onSubmit={submit}>
    <label className="field-label"><span>Hakediş veya kanal</span><input className="ledger-select" type="search" maxLength={80} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hakediş kimliği…" /></label>
    <label className="field-label"><span>Hakediş durumu</span><select className="ledger-select" value={filter} onChange={(e) => setFilter(e.target.value as CloseFilter)}>{closeFilters.map((k) => <option key={k} value={k}>{filterLabels[k]}</option>)}</select></label>
    <button type="submit" className="button button-neutral">Hakedişleri filtrele</button>
  </form>;
}
function BatchProof({ board, item, boundary, move }: DeskProps & { board: CloseBoard; item: BatchSummary }) {
  const notZero = (amount: number | null) => amount === null ? "Kayıt yok" : cash(amount);
  return <section className="panel control-panel control-jump" id="kontrol-dayanak" tabIndex={-1} aria-label="Hakediş dayanağı">
    <SectionTitle title="Hakediş dayanağı" caption={`${item.channel} · ${item.id} · Defter v${board.scope.version}`}><BatchBadge status={item.status} />{boundary.workspace && <TextLink href={ledgerHref(board.scope, boundary, item)}>Defterde hakedişi aç</TextLink>}</SectionTitle>
    <div className="control-pad"><div className="control-stages">{([
      ["01 / BEKLENEN", item.expected, item.allocationCount], ["02 / EKSTRE", item.posted, item.statementCount], ["03 / BANKA", item.bank, item.transferCount],
    ] as const).map(([label, a, count]) => <article key={label}><small>{label}</small><strong>{notZero(a)}</strong><span>{number(count)} kayıt</span></article>)}</div>
      <ValuePairs values={[["Ekstre − dağıtım", delta(item.platformDelta)], ["Banka − ekstre", delta(item.bankDelta)], ["İnceleme gereken satır grubu", number(item.unresolvedLines)]]} />
    </div>
    <ScopeNotice>{statusInfo[item.status].note} Eksik aşama boş kalır; yüklenen sıfır tutarı ayrı gösterilir.</ScopeNotice>
    {board.lineCount > 0 && <div className="control-pad"><details className="control-disclosure" open={item.unresolvedLines > 0 || undefined}>
      <summary>Ekstre kaynak eşleşmeleri · {number(board.lineCount)} satır grubu</summary>
      <div className="table-scroll pin-first control-table" role="region" aria-label="Ekstre satırları tablosu" tabIndex={0}><table><thead><tr><th scope="col">Kaynak olay</th><th scope="col">Dağıtım</th><th scope="col">Ekstre</th><th scope="col">Fark</th><th scope="col">Kontrol</th></tr></thead><tbody>{board.selectedLines.map((r) => <tr key={r.key}><th scope="row">{r.sourceId ?? "Bağlantısız"}{r.sourceKind && <small>{eventLabels[r.sourceKind]}</small>}</th><td>{cash(r.expected)}</td><td>{cash(r.posted)}</td><td>{delta(r.delta)}</td><td>{r.issues.length ? r.issues.map((k) => issueLabels[k]).join(" · ") : r.delta === null ? "Karşılaştırılamadı" : "Kayıtlı eşleşme"}</td></tr>)}</tbody></table></div>
      {board.lineCount > board.selectedLines.length && <p className="card-note">İlk {number(board.selectedLines.length)} grup gösteriliyor. Dayanak CSV tüm kaynak eşleşmelerini içerir.</p>}
    </details></div>}
    <div className="control-proof-heading"><BookOpenCheck size={17} /><h3>Dosya ve kayıt dayanağı</h3><small>{number(board.proof.count)} kayıt</small></div>
    <ControlSources records={board.proof.items} boundary={boundary} scope={board.scope} /><Pages result={board.proof} label="Hakediş dayanağı" onPage={(proofPage) => move({ proofPage }, "kontrol-dayanak")} />
  </section>;
}
