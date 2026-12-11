"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, FlaskConical } from "lucide-react";
import { customerBoard } from "@/lib/customer";
import { demoCustomerBoard } from "@/lib/customer-demo";
import { mergeLedger, type LedgerBook } from "@/lib/ledger/book";
import { readLedgerPackage } from "@/lib/ledger/input";
import { ledgerKinds, type LedgerKind, type InputRow, type LedgerFile } from "@/lib/ledger/model";
import { FileIntake, type IntakePreview } from "./intake";
import { initialSelection, ReportBoard } from "./board";

function inspect(files: LedgerFile[]) {
  const { rows } = readLedgerPackage(files, new Date().toISOString().slice(0, 10));
  return mergeLedger([], rows);
}

export function DemoWorkspace() {
  const [selection, setSelection] = useState(initialSelection), [test, setTest] = useState<LedgerBook<InputRow> | null>(null);
  const report = test ? customerBoard(test, { ...selection, version: 0, head: 0, history: [], today: new Date().toISOString().slice(0, 10) }) : demoCustomerBoard(selection);
  async function validate(files: LedgerFile[]): Promise<IntakePreview> {
    const { added, duplicates, book } = inspect(files);
    const byKind = Object.fromEntries(ledgerKinds.map((k) => [k, 0])) as Record<LedgerKind, number>;
    for (const { event } of added) byKind[event.kind]++;
    return { baseVersion: 0, digest: "local-only", added: added.length, duplicates, afterEvents: book.rows.length, byKind, affectedCount: 0 };
  }
  return <>
    <div className="cw-hero en-dark"><div className="en-wrap cw-hero-inner"><span className="en-chip en-chip-dark"><FlaskConical size={13} aria-hidden="true" /> PUBLIC DEMO · SYNTHETIC ONLY</span><h1>Explore a real workflow.<br />With sample numbers.</h1><p>Filter a recorded close, compare payout evidence, or run a test CSV through the same calculation rules. Nothing here is a customer record.</p><div className="cw-actions"><a href="#test-csv" className="en-btn en-btn-lime">Try a test CSV <ArrowDown size={16} aria-hidden="true" /></a><Link className="en-btn en-btn-invert" href="/close-assistant" prefetch={false}>Close Assistant <ArrowRight size={16} aria-hidden="true" /></Link><Link className="en-btn en-btn-invert" href="/command-center" prefetch={false}>Decision desk <ArrowRight size={16} aria-hidden="true" /></Link><Link className="en-btn en-btn-invert" href="/workspace" prefetch={false}>Private workspace <ArrowRight size={16} aria-hidden="true" /></Link></div></div></div>
    <div className="en-wrap cw-stack">
      {test && <div className="cw-notice cw-test-banner"><p><strong>Local test report.</strong> Only these test files are shown. Nothing was sent or saved.</p><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => { setTest(null); setSelection(initialSelection); }}>Restore sample</button></div>}
      <ReportBoard board={report} mode={test ? "local-test" : "synthetic"} selection={selection} setSelection={setSelection} />
      <FileIntake mode="local-test" validate={validate} apply={async (files) => { setTest(inspect(files).book); setSelection(initialSelection); return { message: "Test report updated above. Reloading clears it." }; }} />
    </div>
  </>;
}
