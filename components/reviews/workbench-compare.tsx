"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowRight, FileDown, GitCompareArrows, ListChecks, NotebookText, Search } from "lucide-react";
import { eventName } from "@/lib/analysis/source";
import { dateLabel, number } from "@/lib/commerce";
import { checkLabels, checkStates, type CloseCheck } from "@/lib/control/close";
import { comparePage, comparisonFilters, type ChangedRecord, type ComparisonFilter, type PacketComparison } from "@/lib/reviews/packet-compare";
import type { PacketRecord } from "@/lib/reviews/packet";
import { packetProofHref } from "@/lib/reviews/packet-location";
import type { VerifiedPacket } from "@/lib/reviews/packet-verify";
import { reviewStateLabel } from "@/lib/reviews/presentation";
import { archiveMode, comparisonCsv, comparisonReceipt, type Verification } from "@/lib/reviews/workbench-export";
import { rangeLabel } from "../analysis/common";
import { Badge, cash, shown } from "../control/common";
import { Pages } from "../ledger/common";
import { EmptyState, SectionTitle } from "../ui";
import { downloadCsv } from "../workspace";
import { workshopText } from "./archive-slot";

const label: Record<ComparisonFilter, string> = { all: "Tüm farklar", "only-b": "Yalnız B’de", "only-a": "Yalnız A’da", relations: "Bağı değişen" };
const tone = { "only-b": "green", "only-a": "amber", relations: "blue" } as const;
const reason = { period: "Dönem içi", sale_anchor: "Özgün satış", reversal_anchor: "Özgün iade", batch_line: "Hakediş satırı", batch_source: "Hakediş kaynağı", cost_coverage: "Maliyet kapsamı" } as const;
function Point({ c, side }: { c: CloseCheck; side: "A" | "B" }) {
  return <span><small>{side} · {checkStates[c.state]}</small><strong>{shown(c.count)}{c.amount === null ? "" : ` · ${cash(c.amount)}`}</strong></span>;
}
function Pair({ title, a, b }: { title: string; a: string; b: string }) {
  return <div className="workshop-pair-metric"><span>{title}</span><div><strong><span className="sr-only">A: </span>{a}</strong><ArrowRight size={13} aria-hidden="true" /><strong><span className="sr-only">B: </span>{b}</strong></div></div>;
}
const amount = (n: number | null) => n === null ? "Kayıt yok" : cash(n);
function FilePair({ pair }: { pair: PacketComparison["files"][number] }) {
  const { a, b, advanced, revised, checksChanged, targetsDiffer } = pair;
  return <li className="workshop-file-pair">
    <header><span className="workshop-file-no" aria-label={`Dosya ${a.number}`}>{String(a.number).padStart(2, "0")}</span><div><h3>{a.title}</h3>
      <p>{rangeLabel(a.period)} · {a.period.channel === "all" ? "Tüm kanallar" : a.period.channel}</p></div><div className="workshop-file-badges">
      {advanced ? <Badge tone="blue">Başlangıç ilerledi</Badge> : revised && <Badge tone="neutral">Revizyon ilerledi</Badge>}
      {targetsDiffer ? <Badge tone="amber">Hedef dayanağı değişti</Badge> : <Badge>Hedef dayanağı aynı</Badge>}</div></header>
    <div className="workshop-pair-grid">
      <Pair title="Dosya revizyonu / başlangıç" a={`r${a.revision} / v${a.baseVersion}`} b={`r${b.revision} / v${b.baseVersion}`} />
      <Pair title="Hedef kayıtlı sonuç" a={amount(a.after.result)} b={amount(b.after.result)} />
      <Pair title="Hedef banka kaydı" a={amount(a.after.bank)} b={amount(b.after.bank)} />
    </div>
    <details className="workshop-inspect"><summary>Dosya durumu ve yedi kontrol · {number(checksChanged)} hedef kontrolü değişti</summary>
      <div className="workshop-pair-grid"><Pair title="İnceleme durumu" a={reviewStateLabel[a.state]} b={reviewStateLabel[b.state]} />
        <Pair title="Takip günü" a={a.due ? dateLabel(a.due, true) : "Açık gün yok"} b={b.due ? dateLabel(b.due, true) : "Açık gün yok"} />
        <Pair title="Fark kapsamındaki kayıt" a={number(a.imported + a.context)} b={number(b.imported + b.context)} /></div>
      <ul className="workshop-checks">{a.checks.map(({ after: before }, i) => { const after = b.checks[i].after, changed = before.state !== after.state || before.count !== after.count || before.amount !== after.amount;
        return <li key={before.key} data-changed={changed}><div><strong>{checkLabels[before.key]}</strong>{changed && <Badge tone="amber">Değişti</Badge>}</div><Point c={before} side="A" /><Point c={after} side="B" /></li>; })}</ul>
    </details>
  </li>;
}
function Lane({ name, row, p, access }: { name: "A" | "B"; row: PacketRecord | null; p: VerifiedPacket; access: boolean }) {
  return <div className="workshop-lane" data-side={name}><strong>{name} · Defter v{p.manifest.cut.version}</strong>
    {row ? <ul>{row.uses.map((u) => {
      const file = p.files[u.file - 1], kind = u.change === "imported" ? "Yeni aktarım" : "Eski bağlam";
      const content = <><b>Dosya {u.file}</b><Badge tone={u.change === "imported" ? "amber" : "blue"}>{kind}</Badge><small>{reason[u.reason]}</small>{access && <ArrowRight size={13} aria-hidden="true" />}</>;
      return <li key={u.file}>{access ? <Link className="workshop-relation" prefetch={false} href={packetProofHref(p.manifest.boundary, { id: file.id, revision: file.revision }, p.manifest.cut.version, { record: row, change: u.change, page: u.page })}
        aria-label={`${name} · ${file.title} · ${kind} · sabit fark kaydını aç`}>{content}</Link> : <span className="workshop-relation">{content}</span>}</li>;
    })}</ul> : <small>Bu paketin farkında yok.</small>}
  </div>;
}
function DiffRecord({ change, data, access }: { change: ChangedRecord; data: PacketComparison; access: boolean }) {
  const { row: r, a, b, kind } = change;
  return <li className="workshop-record" data-change={kind}>
    <div className="workshop-record-head"><strong>{r.id}</strong><Badge tone={tone[kind]}>{label[kind]}</Badge>
      <small>{eventName[r.kind]} · {r.channel} · {dateLabel(r.date, true)} · Defter v{r.version}</small><small>{r.origin.file} · kayıt {number(r.origin.row)}</small></div>
    <div className="workshop-record-lanes"><Lane name="A" row={a} p={data.a} access={access} /><Lane name="B" row={b} p={data.b} access={access} /></div>
  </li>;
}
export function WorkshopComparison({ data, verificationA, verificationB, access }: { data: PacketComparison; verificationA: Verification; verificationB: Verification; access: boolean }) {
  const [filter, setFilter] = useState<ComparisonFilter>("all"), [q, setQ] = useState(""), [input, setInput] = useState(""), [page, setPage] = useState(1);
  const items = useMemo(() => comparePage(data, filter, q, page), [data, filter, q, page]);
  const { a, b, counts } = data;
  function search(e: FormEvent) { e.preventDefault(); setQ(input.trim()); setPage(1); }
  return <>
    <section className="panel workshop-panel" aria-label="A ve B kıyas özeti" id="paket-kiyasi">
      <SectionTitle title="A/B paket kıyası" caption={`${archiveMode(a)} · Aynı ${number(data.files.length)} dosya · A: Defter v${a.manifest.cut.version} → B: Defter v${b.manifest.cut.version}`}><GitCompareArrows size={19} aria-hidden="true" /></SectionTitle>
      <div className="workshop-pad"><dl className="workshop-compare-kpis">{([ ["Yalnız B’nin farkında", counts["only-b"], "green"], ["Yalnız A’nın farkında", counts["only-a"], "amber"], ["Dosya bağı değişti", counts.relations, "blue"], ["Başlangıcı ilerleyen dosya", counts.advanced, "neutral"] ] as const).map(([key, value, color]) =>
        <div key={key} data-tone={color}><dt>{key}</dt><dd>{number(value)}</dd></div>)}</dl>
      <div className="workshop-compare-tools"><p><strong>{number(counts.unchanged)} kayıt bağı aynı.</strong> Yalnız A’da görünen kayıt defterden silinmiş sayılmaz; B’de başlangıç dayanağına geçmiş olabilir.</p>
        <div className="workshop-buttons"><button className="button button-neutral button-compact" type="button" onClick={() => { const out = comparisonCsv(data); downloadCsv(out.filename, out.text); }}><FileDown size={16} aria-hidden="true" /> Kıyas CSV indir</button>
          <button className="button button-primary button-compact" type="button" onClick={() => workshopText(comparisonReceipt(data, verificationA, verificationB))}><NotebookText size={16} aria-hidden="true" /> Toplantı fişi indir</button></div></div></div>
    </section>
    <section className="panel workshop-panel" aria-label="Dosya kesimlerinin kıyası"><SectionTitle title="Dosya dosya ne değişti?" caption="Okun yönü A → B. Parasal değerler her dosyanın hedef kesimindendir, dosyalar arasında toplanmaz."><ListChecks size={18} aria-hidden="true" /></SectionTitle>
      <ol className="workshop-file-pairs">{data.files.map((x) => <FilePair key={x.a.id} pair={x} />)}</ol>
    </section>
    <section className="panel workshop-panel" aria-label="Dayanak bağı değişiklikleri"><SectionTitle title="Dayanak bağı değişiklikleri" caption="Kimlik tür, kanal ve olay numarasıyla eşleşir. Yalnız sayfa değişmesi, bağ değişikliği sayılmaz."><Search size={18} aria-hidden="true" /></SectionTitle>
      <div className="analysis-filters workshop-filters" role="group" aria-label="Kıyas kayıt filtresi">{comparisonFilters.map((f) => <button type="button" key={f} aria-pressed={filter === f} onClick={() => { setFilter(f); setPage(1); }}>{label[f]} <small>{number(counts[f])}</small></button>)}</div>
      <form className="analysis-search workshop-search" onSubmit={search}><label className="field-label"><span>Fark kaydı ara</span><input className="ledger-select" type="search" maxLength={80} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Olay, kanal veya kaynak dosyası" /></label>
        <button className="button button-neutral" type="submit">Kıyası filtrele</button>{q && <button className="button button-neutral" type="button" onClick={() => { setQ(""); setInput(""); setPage(1); }}>Aramayı temizle</button>}</form>
      <p className="workshop-match-count" role="status">{number(items.count)} eşleşme · CSV bütün fark kayıtlarını alır.</p>
      {items.count ? <ul className="workshop-records">{items.items.map((item) => <DiffRecord key={item.key} change={item} data={data} access={access} />)}</ul>
        : <EmptyState icon={GitCompareArrows} title={counts.all ? "Bu filtreyle fark kaydı yok" : "Dayanak bağları aynı"} text={counts.all ? "Tüm farklara dönün veya aramayı temizleyin." : "Dosya durumu veya revizyon ayrı değişebilir; bu iki pakette kayıt bağları değişmemiş."} />}
      <Pages result={items} label="Kıyas kaydı" onPage={setPage} />
    </section>
  </>;
}
