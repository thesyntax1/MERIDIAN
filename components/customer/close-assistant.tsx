"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, FileCheck2, FileInput, ScanLine, ShieldCheck } from "lucide-react";
import { buildCloseSample, closeSampleComparison, closeSampleDay, closeSampleNextVersion } from "@/lib/close-intake-sample";
import { reviewBrief, reviewDetail, reviewStatementCsv } from "@/lib/command/recovery";
import type { ReviewLocation, ReviewScope } from "@/lib/command/model";
import { PayoutReview } from "../command/recovery";
import { FileIntake } from "./intake";

const steps = [
  { number: "01", title: "Match the file", text: "Identify the template from its header.", icon: FileInput },
  { number: "02", title: "Review the checks", text: "Fix blocked records before applying.", icon: FileCheck2 },
  { number: "03", title: "Open the payout", text: "See the separate statement and bank differences.", icon: ScanLine },
];

export function CloseAssistant() {
  const [applied, setApplied] = useState<ReturnType<typeof buildCloseSample> | null>(null);
  const [selected, setSelected] = useState<ReviewLocation | null>(null);
  const result = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (applied) result.current?.focus(); }, [applied]);
  const readers = useMemo(() => {
    const e = applied?.entry, book = applied?.book;
    if (!e || !book) return null;
    const { key, version, to } = e.item;
    function check(pick: ReviewScope, signal: AbortSignal) {
      signal.throwIfAborted();
      if (pick.key !== key || pick.version !== version || pick.to !== to) throw new Error("No practice evidence at this cutoff.");
    }
    return {
      followUp: { head: closeSampleNextVersion, sample: true, transport: closeSampleComparison(book, e.item) },
      load: async (pick: ReviewLocation, signal: AbortSignal) => { check(pick, signal); return reviewDetail(book, e.item, e.batch, pick); },
      brief: async (pick: ReviewLocation, signal: AbortSignal) => { check(pick, signal); return reviewBrief(book, e.item, e.batch, true); },
      statementLines: async (pick: ReviewScope, signal: AbortSignal) => { check(pick, signal); return reviewStatementCsv(book, e.item, e.batch, "synthetic"); },
    };
  }, [applied]);
  return <div className="en-wrap cw-stack cw-close">
    <ol className="cw-close-steps" aria-label="Close assistant steps">{steps.map(({ number, title, text, icon: Icon }) => <li key={number}><span className="cw-close-step-icon"><Icon size={18} aria-hidden="true" /></span><div><span className="cw-close-step-num">STEP {number}</span><strong>{title}</strong><p>{text}</p></div></li>)}</ol>
    <div className="cw-close-grid">
      <FileIntake mode="close-sample" onSelection={() => { setApplied(null); setSelected(null); }} validate={async (files) => buildCloseSample(files).proof}
        apply={async (files, proof) => {
          const next = buildCloseSample(files), scope = next.proof.payout;
          if (proof.digest !== next.proof.digest || !scope || !next.entry) throw new Error("Validate the supplied statement first.");
          setApplied(next); setSelected({ key: scope.key, version: scope.version, to: scope.to, linePage: 1, proofPage: 1 });
          return { message: `Applied ${next.proof.added} synthetic statement records to the practice ledger. Nothing was uploaded or saved.` };
        }} />
      <aside className="cw-close-aside cw-panel" aria-labelledby="practice-context"><span className="cw-icon"><ShieldCheck size={20} aria-hidden="true" /></span><p className="en-kicker">PRACTICE CONTEXT</p><h2 id="practice-context">The other evidence is ready.</h2><p>Sample allocations and independent bank observations are already prepared. You supply the practice statement and check why the recorded amounts differ.</p>
        <dl><div><dt>Channel</dt><dd>Trendyol</dd></div><div><dt>Currency</dt><dd>TRY</dd></div><div><dt>Data</dt><dd>Synthetic only</dd></div></dl><p>This is a rehearsal for the Meridian CSV template. It does not read raw marketplace downloads or accept customer records.</p><Link className="en-text-link" href="/data-guide" prefetch={false}>See the supported templates <ArrowRight size={14} aria-hidden="true" /></Link></aside>
    </div>
    {readers && selected && <section id="close-result" className="cw-close-result" aria-labelledby="close-result-title"><div className="cw-close-result-head"><div><p className="en-kicker">03 / PAYOUT EVIDENCE</p><h2 id="close-result-title" ref={result} tabIndex={-1}>Your first payout review</h2><p>Statement and bank comparisons are independent. A difference is not a verified loss or recovery.</p></div><span className="en-chip">Practice only</span></div>
      <PayoutReview sourceLinks={false} data={{ head: 1, to: closeSampleDay }} selected={selected} choose={setSelected} {...readers} />
      <Link className="en-text-link" href="/command-center" prefetch={false}>Explore the full Decision Desk <ArrowRight size={15} aria-hidden="true" /></Link>
    </section>}
  </div>;
}
