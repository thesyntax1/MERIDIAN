"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ClipboardCheck, Download, GitCompareArrows, ScanLine } from "lucide-react";
import { batchEnglish, customerChannels, enDate, enMoney } from "@/lib/customer";
import { laneCodes, recoveryFilters, type CommandDesk, type DeskQuery, type RecoveryCase, type ReviewDetail, type ReviewLocation, type ReviewScope } from "@/lib/command/model";
import type { PayoutComparisonTransport } from "@/lib/command/payout-comparison";
import { payoutReviewSheet } from "@/lib/command/payout-close";
import { ledgerHref, orderHref } from "@/lib/ledger/order-links";
import { CloseSheetButton } from "./payout-close";
import { PayoutFollowUp, PayoutRecheck, type PayoutFollowUpOptions } from "./payout-recheck";
import { PayoutStatementBridge, PayoutStatementLines } from "./payout-statement";
import { downloadText, err, Pager, saveBrief } from "./ui";

const filterText = { all: "All reviews", shortfall: "Shortfalls", missing: "Missing evidence", rows: "Line differences" };
const measures: { key: "platformBelow" | "bankBelow"; title: string; observed: "comparablePlatform" | "comparableBank" }[] = [
  { key: "platformBelow", title: "Statement below expected", observed: "comparablePlatform" },
  { key: "bankBelow", title: "Bank below statement", observed: "comparableBank" },
];
const pick = (row: RecoveryCase): ReviewLocation => ({ key: row.key, version: row.version, to: row.to, linePage: 1, proofPage: 1 });

type Readers = {
  load: (location: ReviewLocation, signal: AbortSignal) => Promise<ReviewDetail>;
  brief: (location: ReviewLocation, signal: AbortSignal) => Promise<string>;
  statementLines: (scope: ReviewScope, signal: AbortSignal) => Promise<string>;
};
export function RecoveryView({ data, query, update, selected, choose, busy, owner, load, brief, statementLines, comparison, follow, focusSelected }: Readers & {
  data: CommandDesk; query: DeskQuery; update: (pick: DeskQuery) => void; selected: ReviewLocation | null; choose: (location: ReviewLocation | null) => void;
  busy: boolean; owner?: string; comparison: PayoutComparisonTransport; follow: () => void; focusSelected?: boolean;
}) {
  const [comparisonView, setComparisonView] = useState<{ seed?: RecoveryCase } | null>(null);
  const compareButton = useRef<HTMLButtonElement>(null), returnFocus = useRef(false);
  useEffect(() => { if (!comparisonView && returnFocus.current) { returnFocus.current = false; compareButton.current?.focus(); } }, [comparisonView]);
  return <section className="sig-view" aria-labelledby="recovery-heading"><div className="sig-section-head"><div><p className="en-kicker">02 / PAYOUT EVIDENCE</p><h2 id="recovery-heading">Money Recovery Center</h2><p>Find payout differences, trace them to records, and compare ledger versions.</p></div><div className="sig-recovery-head-actions"><span className="en-chip"><ScanLine size={14} aria-hidden="true" /> TRY · {data.head ? `Ledger v${data.head}` : "No saved ledger"}</span>{!comparisonView && <button ref={compareButton} type="button" className="en-btn en-btn-plain en-btn-sm" disabled={busy} onClick={() => setComparisonView({})}><GitCompareArrows size={16} aria-hidden="true" /> Recheck a payout</button>}</div></div>
    {comparisonView ? <PayoutRecheck data={data} seed={comparisonView.seed} owner={owner} deskBusy={busy} transport={comparison} back={() => { returnFocus.current = true; setComparisonView(null); }} /> : <>
    <div className="sig-recovery-metrics">{measures.map(({ key, title, observed }) => <article className="sig-metric" key={key}><p>{title}</p><strong>{enMoney(data.recoveryTotals[key])}</strong><small>{data.recoveryTotals[observed]} comparable batches · shortfalls only</small></article>)}<article className="sig-metric"><p>Needs review</p><strong>{data.recoveryTotals.cases}</strong><small>{data.recoveryTotals.missing} with missing stages · {data.recoveryTotals.rowReview} with line issues</small></article></div>
    <p className="sig-note sig-amber"><strong>These amounts are not recoveries.</strong> Each column is a separate comparison. Do not add them, and do not treat absent evidence as zero.</p>
    <div className="sig-recovery-grid"><div className="sig-payout-list"><div className="sig-queue-head"><div className="sig-field"><label htmlFor="recovery-filter">Review filter</label><select id="recovery-filter" value={query.recoveryFilter} onChange={(e) => { choose(null); update({ ...query, recoveryFilter: e.target.value as DeskQuery["recoveryFilter"], recoveryPage: 1 }); }}>{recoveryFilters.map((f) => <option value={f} key={f}>{filterText[f]}</option>)}</select></div></div>
      {data.recovery.items.length ? <ul>{data.recovery.items.map((row) => <li key={row.key}><button className="sig-payout-choice" type="button" aria-pressed={selected?.key === row.key && selected.version === row.version && selected.to === row.to} disabled={busy} onClick={() => choose(pick(row))}><span><strong>{row.id}</strong><small>{customerChannels[row.channel]} · {batchEnglish[row.status]}</small></span><ArrowRight size={17} aria-hidden="true" /></button></li>)}</ul> : <div className="sig-empty"><ClipboardCheck size={23} aria-hidden="true" /><h3>No reviews in this view</h3><p>There may be no matching payouts, or supporting files may not have been imported. A quiet list does not confirm that every payout is correct.</p></div>}
      <Pager view={data.recovery} change={(recoveryPage) => { choose(null); update({ ...query, recoveryPage }); }} label="Payout review pages" busy={busy} /></div>
      {selected ? <PayoutReview key={`${selected.key}:${selected.version}:${selected.to}`} data={data} owner={owner} selected={selected} choose={choose} focusHeading={focusSelected} load={load} brief={brief} statementLines={statementLines} follow={follow} followUp={owner ? { head: data.head, blocked: busy, transport: comparison } : undefined} compare={(seed) => setComparisonView({ seed })} /> : <div className="sig-panel sig-empty"><ScanLine size={27} aria-hidden="true" /><h3>Choose a payout to inspect</h3><p>See linked orders, the two differences, and file-and-record references at a fixed ledger cutoff.</p></div>}
    </div></>}
    <details className="sig-coverage"><summary>What this review can and cannot establish</summary><p>Bank evidence checks receipt, not the cause of a deduction. Sales references include recorded seller discounts; they do not verify promotion funding or contract terms. A ledger refund does not prove a warehouse received the item. Warehouse returns and supplier invoice comparisons need independent records not present in this ledger format.</p></details>
  </section>;
}
export function PayoutReview({ data, owner, selected, choose, load, brief, statementLines, follow, followUp, compare, focusHeading, sourceLinks = true }: Readers & {
  data: Pick<CommandDesk, "head" | "to">; owner?: string; selected: ReviewLocation; choose: (location: ReviewLocation) => void;
  follow?: () => void; followUp?: PayoutFollowUpOptions; compare?: (item: RecoveryCase) => void; focusHeading?: boolean; sourceLinks?: boolean;
}) {
  const [loaded, setLoaded] = useState<{ request: ReviewLocation; view: ReviewDetail } | null>(null);
  const [readError, setReadError] = useState(""), [downloadError, setDownloadError] = useState(""), [retry, setRetry] = useState(0);
  const [reporting, setReporting] = useState<"brief" | "csv" | null>(null), exportRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    load(selected, controller.signal).then((value) => { if (!controller.signal.aborted) setLoaded({ request: selected, view: value }); })
      .catch((failure) => { if (!controller.signal.aborted) setReadError(err(failure)); });
    return () => controller.abort();
  }, [selected, load, retry]);
  useEffect(() => () => exportRef.current?.abort(), []);
  const heading = useRef<HTMLHeadingElement>(null), filter = selected.lineFilter ?? "all", review = loaded?.view, ready = !!review;
  useEffect(() => { if (ready && focusHeading) heading.current?.focus(); }, [ready, focusHeading]);
  // A page may be clamped. Match the completed request rather than the returned page number.
  const lineReady = review?.lineFilter === filter && loaded?.request.linePage === selected.linePage;
  const proofReady = loaded?.request.proofPage === selected.proofPage;
  function turn(patch: Partial<ReviewLocation>) { setReadError(""); choose({ ...selected, ...patch }); }
  function retryRead() { setReadError(""); setRetry((n) => n + 1); }
  async function download(format: "brief" | "csv") {
    if (!review || exportRef.current) return;
    const exportController = new AbortController(); exportRef.current = exportController;
    const signal = exportController.signal, { key, version, to } = selected;
    setDownloadError(""); setReporting(format);
    try {
      if (format === "brief") {
        const text = await brief(selected, signal);
        if (!signal.aborted) saveBrief(`meridian-review-${review.item.id}-v${version}.txt`, text);
      } else {
        const csv = await statementLines({ key, version, to }, signal);
        if (!signal.aborted) downloadText(`meridian-statement-lines-${owner ? "private" : "synthetic"}-${laneCodes[review.item.channel]}-${review.item.id}-v${version}-${to}.csv`, csv, "text/csv;charset=utf-8");
      }
    } catch (failure) { if (!signal.aborted) setDownloadError(err(failure)); }
    finally { if (!signal.aborted) { exportRef.current = null; setReporting(null); } }
  }
  if (!review) return <div className="sig-panel sig-empty" role={readError ? "alert" : "status"}><p>{readError || "Reading pinned payout evidence…"}</p>{readError && <button className="en-btn en-btn-sm en-btn-plain" type="button" onClick={retryRead}>Retry evidence</button>}</div>;
  const { item, from, reasons, checks, orders, orderCount, records, lines, statement } = review;
  const boundary = owner ? { workspace: owner } : { demo: true };
  const scope = { from, to: item.to, version: item.version, channel: item.channel };
  return <article className="sig-panel sig-review" aria-label={`Payout review ${item.id}`}>
    <div className="sig-review-head"><div><p className="en-kicker">PAYOUT REVIEW / V{item.version}</p><h3 ref={heading} tabIndex={focusHeading ? -1 : undefined}>{item.id}</h3><p>{customerChannels[item.channel]} · as of {enDate(item.to)}</p></div><span className="en-chip cw-chip-review">{batchEnglish[item.status]}</span></div>
    {(item.version !== data.head || item.to !== data.to) && <p className="sig-note sig-amber">Historical evidence. These figures are pinned to v{item.version} through {enDate(item.to)}.</p>}
    <dl className="sig-stages"><div><dt>Expected allocation</dt><dd>{enMoney(item.expected)}</dd></div><div><dt>Platform statement</dt><dd>{enMoney(item.posted)}</dd></div><div><dt>Bank observed</dt><dd>{enMoney(item.bank)}</dd></div></dl>
    <dl className="sig-stage-deltas"><div><dt>Statement − expected</dt><dd className={item.platformDelta && item.platformDelta < 0 ? "sig-negative" : undefined}>{enMoney(item.platformDelta)}</dd></div><div><dt>Bank − statement</dt><dd className={item.bankDelta && item.bankDelta < 0 ? "sig-negative" : undefined}>{enMoney(item.bankDelta)}</dd></div></dl>
    <div className="sig-close-handoff"><p><strong>Close handoff</strong> · One page with this cut, missing evidence and the next check.</p><CloseSheetButton key={`${item.key}:${item.version}:${item.to}`} sheet={payoutReviewSheet(item, owner ? "private" : "synthetic")} /></div>
    {followUp && <PayoutFollowUp key={`${item.key}:${item.version}:${item.to}`} baseline={item} owner={owner} {...followUp} />}
    <PayoutStatementBridge bridge={statement} />
    <PayoutStatementLines bridge={statement} filter={filter} lines={lineReady ? lines : null} failed={!!readError} exportBusy={reporting !== null} exporting={reporting === "csv"}
      changeFilter={(lineFilter) => turn({ lineFilter, linePage: 1 })} page={(linePage) => turn({ linePage })} download={() => download("csv")} />
    {reasons.length > 0 && <section className="sig-reasons" aria-labelledby="payout-differences"><h4 id="payout-differences">Statement difference by source type</h4><p>Net contributions, not verified causes. Unmatched lines are not assigned to a fee or refund category.</p><dl>{reasons.map(({ label, lines, delta }) => <div key={label}><dt>{label} <small>· {lines} {lines === 1 ? "line" : "lines"}</small></dt><dd className={delta < 0 ? "sig-negative" : undefined}>{enMoney(delta)}</dd></div>)}</dl></section>}
    <div className="sig-review-checks"><h4>Next checks</h4><ol>{checks.map((text) => <li key={text}>{text}</li>)}</ol><div className="sig-order-links"><strong>Linked orders ({orderCount})</strong>{orders.length ? <ul>{orders.map((id) => <li key={id}>{sourceLinks ? <Link className="en-inline" prefetch={false} href={orderHref({ ...boundary, scope, order: { id, channel: item.channel } })}>{id} <ArrowUpRight size={12} aria-hidden="true" /><span className="en-sr"> (order evidence, in Turkish)</span></Link> : id}</li>)}</ul> : <span>None linked in this evidence</span>}{orderCount > orders.length && <span>+ {orderCount - orders.length} more in the brief</span>}</div></div>
    <details className="sig-evidence"><summary>File and record evidence <span>{records.count}</span></summary>
      {proofReady ? <><ul className="sig-proof-list">{records.items.map((record) => <li key={record.key}><div><strong>{record.kind}</strong><small>{record.reference} · {enDate(record.on)} · {enMoney(record.amount)}</small></div><small>{record.origin.file} · record {record.origin.row} · v{record.version}</small></li>)}</ul>
        <Pager view={records} change={(proofPage) => turn({ proofPage })} label="Evidence record pages" /></> : !readError && <p role="status">Reading evidence records…</p>}</details>
    {readError && <div className="sig-note sig-rose" role="alert">{readError} <button className="en-btn en-btn-sm en-btn-plain" type="button" onClick={retryRead}>Retry evidence</button></div>}
    {downloadError && <p className="sig-note sig-rose" role="alert">{downloadError}</p>}
    <div className="sig-actions"><button type="button" className="en-btn en-btn-green" disabled={reporting !== null} onClick={() => download("brief")}><Download size={16} aria-hidden="true" /> {reporting === "brief" ? "Preparing…" : "Download review brief"}</button>{compare && <button type="button" className="en-btn en-btn-plain" onClick={() => compare(item)}><GitCompareArrows size={16} aria-hidden="true" /> Compare this payout</button>}{follow && <button type="button" className="en-btn en-btn-plain" onClick={follow}>Back to Daily Command <ArrowRight size={16} aria-hidden="true" /></button>}</div><p className="sig-quiet">Draft only. Nothing is submitted to a platform or sent to a bank. {sourceLinks && <Link prefetch={false} className="en-inline" href={ledgerHref(scope, boundary, item)}>Open payout records <span lang="tr">(Türkçe)</span> <ArrowUpRight size={12} aria-hidden="true" /></Link>}</p>
  </article>;
}
