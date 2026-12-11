"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, Download, GitCompareArrows, ScanLine } from "lucide-react";
import { channels, type Channel } from "@/lib/commerce";
import { readPayoutComparison } from "@/lib/command/input";
import { laneCodes, type CommandDesk, type RecoveryCase, type ReviewScope } from "@/lib/command/model";
import { payoutComparisonSheet, payoutFollowUpPick } from "@/lib/command/payout-close";
import { comparisonParams, payoutComparisonHeadline, payoutComparisonValues, type PayoutComparison, type PayoutComparisonPick, type PayoutComparisonTransport } from "@/lib/command/payout-comparison";
import { batchEnglish, customerChannels, enDate, enMoney } from "@/lib/customer";
import type { LedgerKind } from "@/lib/ledger/model";
import { ledgerHref } from "@/lib/ledger/order-links";
import { CloseSheetButton } from "./payout-close";
import { downloadText, err, Pager } from "./ui";

const kinds: Record<LedgerKind, string> = { sale: "Sale", refund: "Refund", charge: "Cost / fee", allocation: "Allocation", statement: "Statement", transfer: "Bank observation" };

function ComparisonReport({ result, owner, busy, download, page, sourceLinks = true, heading }: {
  result: PayoutComparison; owner?: string; busy: boolean; download: () => void; page: (n: number) => void;
  sourceLinks?: boolean; heading?: RefObject<HTMLHeadingElement | null>;
}) {
  const title = useId(), { scope, id, channel, before, after, outside, records, payoutRows, linkedRows } = result;
  const source = (version: number, from: string) => ledgerHref({ version, from, to: scope.to, channel }, owner ? { workspace: owner } : { demo: true }, { id, channel });
  return <article className="sig-panel sig-recheck-report" aria-labelledby={title}>
    <div className="sig-review-head"><div><p className="en-kicker">FIXED COMPARISON / TRY</p>{heading ? <h5 id={title} ref={heading} tabIndex={-1}>{id} · new evidence check</h5> : <h3 id={title}>{id}</h3>}<p>{customerChannels[channel]} · Both versions through {enDate(scope.to)}</p></div><span className="en-chip">v{scope.before} → v{scope.after}</span></div>
    <div className="sig-note sig-recheck-outcome"><strong>{payoutComparisonHeadline(result)}</strong><p>{after.unresolvedLines ? `${after.unresolvedLines} unresolved ${after.unresolvedLines === 1 ? "line remains" : "lines remain"} at v${scope.after}. ` : ""}Changes in recorded amounts are not proof of a recovery.</p></div>
    <table className="sig-recheck-table"><caption className="en-sr">Amounts and line counts in both ledger versions</caption><thead><tr><th scope="col">Measure</th><th scope="col">v{scope.before}</th><th scope="col">v{scope.after}</th><th scope="col">Change</th></tr></thead><tbody>{payoutComparisonValues(result).map(({ key, label, unit, before, after, change }) => {
      const value = (amount: number | null) => unit === "try" ? enMoney(amount) : amount ?? "—";
      return <tr key={key} className={key === "platformDelta" || key === "bankDelta" ? "sig-recheck-stage" : undefined}><th scope="row">{label}</th><td>{value(before)}</td><td>{value(after)}</td><td>{before === null && after !== null ? <span className="sig-recheck-new">New evidence</span> : <>{change !== null && change > 0 ? "+" : ""}{value(change)}</>}</td></tr>;
    })}</tbody></table>
    <p className="sig-quiet">A dash means no observation or comparison. Zero is recorded separately. Do not add the two stage differences.</p>
    <div className="sig-recheck-status"><span>v{scope.before} · {before ? batchEnglish[before.status] : "No payout records"}</span><span>v{scope.after} · {batchEnglish[after.status]}</span></div>
    <section className="sig-recheck-evidence" aria-labelledby={`${title}-records`}>
      {heading ? <h6 id={`${title}-records`}>Evidence added to this payout</h6> : <h4 id={`${title}-records`}>Evidence added to this payout</h4>}
      <p className="sig-quiet">{payoutRows} new payout {payoutRows === 1 ? "row" : "rows"} · {linkedRows} newly linked {linkedRows === 1 ? "record" : "records"}. Linked context carries no separate payout amount.</p>
      {outside > 0 && <p className="sig-note sig-amber">{outside} newly imported payout {outside === 1 ? "row is" : "rows are"} dated after this cutoff and excluded.</p>}
      {records.items.length ? <ul className="sig-proof-list">{records.items.map((r) => <li key={r.key}><div><strong>{kinds[r.kind]} · {r.id}</strong><small>{enDate(r.date)} · {r.role === "payout" ? enMoney(r.payoutAmount) : r.addition === "older_context" ? "Older linked context" : "Newly imported linked source"}</small></div><small>{r.origin.file} · record {r.origin.row} · first saved in v{r.version}</small></li>)}</ul> : <p className="sig-quiet">No new payout rows or linked records in these two cuts.</p>}
      <Pager view={records} change={page} label="Added evidence pages" busy={busy} />
    </section>
    <div className="sig-actions">
      <button type="button" className="en-btn en-btn-green en-btn-sm" onClick={download} disabled={busy}><Download size={15} aria-hidden="true" /> Download comparison CSV</button>
      <CloseSheetButton sheet={payoutComparisonSheet(result, owner ? "private" : "synthetic")} disabled={busy} label="Preview comparison close sheet" />
      {sourceLinks && before && <Link className="en-btn en-btn-plain en-btn-sm" href={source(scope.before, before.firstDate)} prefetch={false}>Open v{scope.before} records <span lang="tr">(Türkçe)</span> <ArrowUpRight size={12} aria-hidden="true" /></Link>}
      {sourceLinks && owner && <Link className="en-btn en-btn-plain en-btn-sm" href={source(scope.after, after.firstDate)} prefetch={false}>Open v{scope.after} records <span lang="tr">(Türkçe)</span> <ArrowUpRight size={12} aria-hidden="true" /></Link>}
    </div>
  </article>;
}

function useComparison(transport: PayoutComparisonTransport, blocked: boolean, owner?: string) {
  const [result, setResult] = useState<PayoutComparison | null>(null), [problem, setProblem] = useState("");
  const [pending, setPending] = useState<"read" | "csv" | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const busy = blocked || !!pending;
  function clear() { setResult(null); setProblem(""); }
  async function run(kind: "read" | "csv", work: (signal: AbortSignal) => Promise<void>) {
    if (request.current || busy) return;
    const controller = new AbortController(); request.current = controller; setPending(kind); setProblem("");
    try { await work(controller.signal); }
    catch (failure) { if (!controller.signal.aborted) setProblem(err(failure)); }
    finally { if (request.current === controller) request.current = null; if (!controller.signal.aborted) setPending(null); }
  }
  function read(pick: PayoutComparisonPick) {
    void run("read", async (signal) => {
      const view = await transport.read(pick, signal);
      if (signal.aborted) return;
      const { key, before, after, to } = view.scope;
      if (key !== pick.key || before !== pick.before || after !== pick.after || to !== pick.to) throw new Error("The comparison did not match the selected versions and date. Try again.");
      setResult(view);
    });
  }
  function download() {
    if (!result) return;
    void run("csv", async (signal) => {
      const { scope, id, channel } = result;
      const csv = await transport.csv({ ...scope, page: 1 }, signal);
      if (!signal.aborted) downloadText(`meridian-payout-${owner ? "private" : "synthetic"}-${laneCodes[channel]}-${id}-v${scope.before}-v${scope.after}-${scope.to}.csv`, csv, "text/csv;charset=utf-8");
    });
  }
  return { busy, pending, problem, result, setProblem, clear, read, download };
}

export type PayoutFollowUpOptions = { head: number; transport: PayoutComparisonTransport; blocked?: boolean; sample?: boolean };

export function PayoutFollowUp({ baseline, head, transport, blocked = false, sample = false, owner }: PayoutFollowUpOptions & { baseline: ReviewScope; owner?: string }) {
  const { result, busy, pending, problem, read, download } = useComparison(transport, blocked, owner);
  const target = payoutFollowUpPick(baseline, head), compared = result?.scope.after;
  const id = useId(), heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (compared !== undefined) heading.current?.focus(); }, [compared]);
  return <section className="sig-close-follow" aria-labelledby={id}>
    <div className="sig-close-follow-head"><div><p className="en-kicker">FIXED-DATE FOLLOW-UP</p><h4 id={id}>What changed since this review?</h4>
      <p>Baseline v{baseline.version} · both versions through {enDate(baseline.to)}.</p>
      {sample && <p>Sample v2 adds one synthetic bank observation to this practice ledger. The original review stays on v1.</p>}
    </div>
      {target && compared !== target.after && <button type="button" className="en-btn en-btn-sm en-btn-green" onClick={() => read(target)} disabled={busy}>
        <GitCompareArrows size={16} aria-hidden="true" /> {sample ? `Compare with sample v${target.after}` : `Compare with v${target.after}`}
      </button>}
    </div>
    {!target && <p className="sig-quiet">No later ledger version is loaded. Refresh the desk after new evidence is imported.</p>}
    {result && target && compared !== target.after && <p className="sig-note">The result below stays pinned. Compare with v{head} to include another ledger version.</p>}
    {pending && <p className="sig-note" role="status">{pending === "csv" ? "Preparing the fixed comparison CSV…" : "Comparing the same payout at the fixed date…"}</p>}
    {problem && <p className="sig-note sig-rose" role="alert">{problem}{result && " The last successful comparison is still shown below."}</p>}
    {result && <ComparisonReport result={result} sourceLinks={!sample} heading={heading} owner={owner} busy={busy} download={download} page={(page) => read({ ...result.scope, page })} />}
  </section>;
}

type Props = { data: CommandDesk; seed?: RecoveryCase; owner?: string; deskBusy: boolean; transport: PayoutComparisonTransport; back: () => void };
export function PayoutRecheck({ data, seed, owner, deskBusy, transport, back }: Props) {
  const head = transport.example?.head ?? data.head;
  const [channel, setChannel] = useState<Channel>(seed?.channel ?? transport.example?.channel ?? channels[0]);
  const [payout, setPayout] = useState(seed?.id ?? transport.example?.id ?? "");
  const [before, setBefore] = useState(String(seed && seed.version < head ? seed.version : Math.max(1, head - 1)));
  const [after, setAfter] = useState(String(head || 1));
  const [to, setTo] = useState(seed?.to ?? data.to ?? data.today);
  const { result, busy, problem, pending, setProblem, clear, read, download } = useComparison(transport, deskBusy, owner);
  const title = useRef<HTMLHeadingElement>(null), id = useId();
  useEffect(() => { title.current?.focus(); }, []);
  function edit<T>(set: (value: T) => void, value: T) { set(value); clear(); }
  function submit(event: FormEvent) {
    event.preventDefault(); if (busy || head < 2) return;
    try {
      const { csv: _csv, ...pick } = readPayoutComparison(new URLSearchParams({ compare: `recovery:${laneCodes[channel]}:${payout.trim()}`, before, after, to }), data.today);
      if (pick.after > head) throw new Error(`Choose a version up to v${head}. Refresh the desk to check for newer versions.`);
      read(pick);
    } catch (failure) { setProblem(err(failure)); }
  }
  return <section className="sig-recheck" aria-labelledby={`${id}-title`}>
    <div className="sig-recheck-head"><div><p className="en-kicker">MONEY RECOVERY / FOLLOW-UP</p><h3 ref={title} tabIndex={-1} id={`${id}-title`}>Compare payout versions</h3><p>Check what changed without confusing a new import with cash received.</p></div><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={back}><ArrowLeft size={14} aria-hidden="true" /> Back to payout reviews</button></div>
    {transport.example && <p className="sig-note">Synthetic comparison: the example adds one bank row in v2. The rest of the demo still uses v1.</p>}
    {head < 2 && <p className="sig-note sig-amber">Two ledger versions are needed. <Link className="en-inline" href="/workspace" prefetch={false}>Open ledger &amp; imports</Link> to review or add new records. Nothing is imported here.</p>}
    {pending && <p className="sig-note" role="status">{pending === "csv" ? "Preparing the fixed comparison CSV…" : "Comparing the two ledger cuts…"}</p>}
    {problem && <p className="sig-note sig-rose" role="alert">{problem}</p>}
    <div className="sig-recheck-grid">
      <form className="sig-panel sig-recheck-form" aria-label="Payout comparison basis" onSubmit={submit}>
        <div><p className="en-kicker">01 / CHOOSE THE CUTS</p><h4>Comparison basis</h4></div>
        <fieldset disabled={busy || head < 2}>
          <div className="sig-field"><label htmlFor={`${id}-channel`}>Channel</label><select id={`${id}-channel`} value={channel} onChange={(e) => edit(setChannel, e.target.value as Channel)}>{channels.map((lane) => <option value={lane} key={lane}>{customerChannels[lane]}</option>)}</select></div>
          <div className="sig-field"><label htmlFor={`${id}-ref`}>Payout reference</label><input id={`${id}-ref`} value={payout} onChange={(e) => edit(setPayout, e.target.value)} required maxLength={80} placeholder="Enter a batch ID" autoComplete="off" /></div>
          <div className="sig-recheck-versions"><div className="sig-field"><label htmlFor={`${id}-before`}>Earlier version</label><input id={`${id}-before`} type="number" step={1} required min={1} max={Math.max(1, head - 1)} value={before} onChange={(e) => edit(setBefore, e.target.value)} /></div><div className="sig-field"><label htmlFor={`${id}-after`}>Later version</label><input id={`${id}-after`} type="number" step={1} required min={2} max={Math.max(2, head)} value={after} onChange={(e) => edit(setAfter, e.target.value)} /></div></div>
          <div className="sig-field"><label htmlFor={`${id}-to`}>Include records through</label><input id={`${id}-to`} type="date" required min="2000-01-01" max={data.today} value={to} onChange={(e) => edit(setTo, e.target.value)} /></div>
          <button className="en-btn en-btn-sm en-btn-green" type="submit" disabled={busy || head < 2}><GitCompareArrows size={16} aria-hidden="true" /> Compare versions</button>
        </fieldset>
        <p className="sig-quiet">{head ? `Latest available version: v${head}. ` : ""}The same inclusive record date applies to both versions. Older dates added in a newer import still count if they fall within the cut.</p>
        {result && result.scope.after < head && <p className="sig-note">v{head} is available. This result stays pinned to v{result.scope.before} and v{result.scope.after}; change the later version and compare again to include it.</p>}
      </form>
      {result ? <ComparisonReport result={result} owner={owner} busy={busy} download={download} page={(page) => read({ ...result.scope, page })} /> : <div className="sig-panel sig-empty sig-recheck-empty"><ScanLine size={26} aria-hidden="true" /><h3>Same payout, two versions</h3><p>Review the expected, statement and bank amounts separately. You can recheck a payout even if it no longer appears in the review queue.</p></div>}
    </div>
  </section>;
}
