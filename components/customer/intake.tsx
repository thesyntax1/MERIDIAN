"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronDown, FileCheck2, FileUp, X } from "lucide-react";
import { inspectCloseFiles, type DropReview, type IntakePreview, type IntakeResult } from "@/lib/close-intake";
import { allowedCloseSample, closeSample, closeSampleWithIssue } from "@/lib/close-intake-sample";
import { batchEnglish, customerChannels, customerFileLabels, enDate, enInt } from "@/lib/customer";
import { describeLedgerIssue } from "@/lib/customer-errors";
import { csvLimit } from "@/lib/csv";
import { validLedgerFilename } from "@/lib/ledger/input";
import { LedgerError, ledgerKinds, maxPackageBytes, type LedgerFile, type LedgerKind } from "@/lib/ledger/model";
import { sampleFiles } from "@/lib/ledger/sample";
import { TemplateDrop } from "./file-drop";

export type { IntakePreview } from "@/lib/close-intake";
export class CustomerRequestError extends Error {
  constructor(readonly status: number, message: string, readonly location?: LedgerError["location"]) { super(message); }
}
type Intakes = { validate: (files: LedgerFile[]) => Promise<IntakePreview>; apply: (files: LedgerFile[], review: IntakePreview) => Promise<IntakeResult> };
type Uploads = Partial<Record<LedgerKind, File>>;
const optional: LedgerKind[] = ["refund", "allocation", "statement", "transfer"];
const sampleHref = (csv: string) => `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
function issueText(error: unknown) {
  const details = error instanceof LedgerError ? describeLedgerIssue(error) : error instanceof CustomerRequestError ? { error: error.message, location: error.location } : { error: "Could not process these files. Check the selection and try again.", location: undefined };
  const loc = details.location;
  return loc ? `${loc.file}${loc.row === undefined ? "" : ` · record ${loc.row}`}${loc.field ? ` · ${loc.field}` : ""}: ${details.error}` : details.error;
}
const tooLarge = (files: File[]) => files.some((f) => f.size > csvLimit) || files.reduce((total, file) => total + file.size, 0) > maxPackageBytes;
function decode(file: File) { return file.arrayBuffer().then((data) => new TextDecoder("utf-8", { fatal: true }).decode(data)); }
async function readFiles(uploads: Uploads) {
  const entries = Object.entries(uploads) as [LedgerKind, File][];
  if (tooLarge(entries.map(([, file]) => file))) throw new LedgerError("size", "File size");
  return Promise.all(entries.map(async ([kind, file]): Promise<LedgerFile> => {
    if (!validLedgerFilename(file.name)) throw new LedgerError("file", "File type", { file: file.name });
    try { return { kind, name: file.name, csv: await decode(file) }; }
    catch { throw new LedgerError("file", "UTF-8 required", { file: file.name }); }
  }));
}

export function FileIntake({ mode, validate, apply, onSelection }: Intakes & { mode: "private" | "local-test" | "close-sample"; onSelection?: () => void }) {
  const [uploads, setUploads] = useState<Uploads>({}), [sample, setSample] = useState(false), [drop, setDrop] = useState<DropReview | null>(null);
  const [consent, setConsent] = useState(false), [review, setReview] = useState<{ proof: IntakePreview; files: LedgerFile[] } | null>(null);
  const [stage, setStage] = useState<"read" | "validate" | "apply" | null>(null), [result, setResult] = useState<IntakeResult | null>(null), [error, setError] = useState("");
  const [reset, setReset] = useState(0), lock = useRef(false), alive = useRef(true);
  const id = useId(), local = mode === "local-test", practice = mode === "close-sample", busy = stage !== null;
  const hasFiles = drop ? !!drop.files : sample || Object.keys(uploads).length > 0;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function clearFeedback() { setReview(null); setError(""); setResult(null); }
  function newSelection() { clearFeedback(); setConsent(false); onSelection?.(); }
  function resetUploads() { setUploads({}); setSample(false); setReset((n) => n + 1); }
  function beginDrop() { resetUploads(); newSelection(); setDrop(null); }
  function loadPractice(file: LedgerFile) { beginDrop(); setDrop(inspectCloseFiles([file], allowedCloseSample)); }
  function clearDrop() { beginDrop(); }
  async function chooseDrop(files: File[]) {
    if (lock.current) return;
    beginDrop();
    if (files.length > (practice ? 1 : ledgerKinds.length)) { setDrop({ files: null, entries: [], issue: practice ? "Select one supplied practice CSV." : "Select one to six CSV files." }); return; }
    if (tooLarge(files)) { setDrop({ files: null, entries: [], issue: "Use at most 580 KB per file and 1.4 MB per selection." }); return; }
    lock.current = true; setStage("read");
    try {
      const input = await Promise.all(files.map(async (file) => ({ name: file.name, csv: validLedgerFilename(file.name) ? await decode(file).catch(() => null) : null })));
      if (alive.current) setDrop(inspectCloseFiles(input, practice ? allowedCloseSample : undefined));
    } catch (error) { if (alive.current) setError(issueText(error)); }
    finally { lock.current = false; if (alive.current) setStage(null); }
  }
  async function verify() {
    if (!hasFiles || !consent || lock.current) return;
    lock.current = true; setStage("validate"); clearFeedback();
    try {
      const files = drop?.files ?? (sample ? sampleFiles : await readFiles(uploads));
      const proof = await validate(files);
      if (alive.current) setReview({ proof, files });
    } catch (err) { if (alive.current) setError(issueText(err)); }
    finally { lock.current = false; if (alive.current) setStage(null); }
  }
  async function save() {
    if (!review?.proof.added || lock.current || !consent) return;
    lock.current = true; setStage("apply"); setError("");
    try {
      const applied = await apply(review.files, review.proof);
      if (alive.current) { setReview(null); setDrop(null); resetUploads(); setConsent(false); setResult(applied); }
    } catch (err) { if (alive.current) { setReview(null); setError(issueText(err)); } }
    finally { lock.current = false; if (alive.current) setStage(null); }
  }
  function field(kind: LedgerKind) {
    const fieldId = `${id}-${kind}`, file = uploads[kind];
    return <div className="cw-file" key={kind}><div><label htmlFor={fieldId}>{customerFileLabels[kind].label}</label><p id={`${fieldId}-help`}>{customerFileLabels[kind].help}</p></div>
      <div className="cw-file-input"><input key={reset} id={fieldId} type="file" accept=".csv,text/csv" disabled={busy || sample} aria-describedby={`${fieldId}-help`} onChange={(e) => {
        const selected = e.currentTarget.files?.[0]; setDrop(null);
        setUploads((current) => { const next = { ...current }; if (selected) next[kind] = selected; else delete next[kind]; return next; }); newSelection();
      }} />{file && <button type="button" title={`Remove ${customerFileLabels[kind].label} file`} aria-label={`Remove ${customerFileLabels[kind].label} file`} className="cw-remove" disabled={busy} onClick={() => { const input = document.getElementById(fieldId) as HTMLInputElement; input.value = ""; setUploads((current) => { const next = { ...current }; delete next[kind]; return next; }); newSelection(); }}><X size={15} aria-hidden="true" /></button>}</div></div>;
  }
  const slots = () => <><div className="cw-file-grid">{field("sale")}{field("charge")}</div><details className="cw-optional"><summary>Refunds &amp; payout files <ChevronDown size={16} aria-hidden="true" /></summary><div className="cw-file-grid">{optional.map(field)}</div></details></>;
  const payout = review?.proof.payout;
  return <section className="cw-panel cw-intake" id={local ? "test-csv" : "import"} aria-labelledby={`${id}-heading`}>
    <div className="cw-panel-head"><div><h2 id={`${id}-heading`}>{local ? "Test a CSV in your browser" : practice ? "Check the practice statement" : "Import records"}</h2><p>{local ? "Use synthetic values only. Test files stay on this page and reset on reload." : practice ? "Spot and fix a format issue before applying a synthetic statement to the rehearsal." : "Drop known templates together. Files are only sent after you confirm and select Validate files."}</p></div><FileUp size={22} aria-hidden="true" /></div>
    <div className="cw-intake-body">
      {!practice && <div className="cw-intake-tools"><Link className="en-text-link" href="/data-guide" prefetch={false}>CSV formats &amp; templates <ArrowRight size={15} aria-hidden="true" /></Link>{local && <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => { setSample(!sample); setUploads({}); setReset((n) => n + 1); newSelection(); }}>{sample ? "Clear example package" : "Load example files"}</button>}</div>}
      {!local && <TemplateDrop view={drop} choose={chooseDrop} clear={clearDrop} busy={busy} reading={stage === "read"} sample={practice} />}
      {practice && <div className="cw-practice-sources">
        <div><strong>Try the row check</strong><p>Practice with a Trendyol statement written in the Meridian template, not a raw marketplace export.</p></div>
        <div className="cw-actions"><button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => loadPractice(closeSampleWithIssue)}>Use sample with an error</button>
          <button type="button" className="en-btn en-btn-sm en-btn-plain" disabled={busy} onClick={() => loadPractice(closeSample)}>{drop && !drop.files ? "Replace with corrected sample" : "Use corrected sample"}</button>
          <a className="en-inline" download={closeSampleWithIssue.name} href={sampleHref(closeSampleWithIssue.csv)}>Download sample CSV</a></div>
      </div>}
      {local && (sample ? <p className="cw-notice"><Check size={16} aria-hidden="true" /> Example package loaded: {sampleFiles.map((f) => f.name).join(", ")}.</p> : slots())}
      {mode === "private" && !drop && <details className="cw-optional cw-manual"><summary>Choose file slots manually <ChevronDown size={16} aria-hidden="true" /></summary>{slots()}</details>}
      {!practice && <p className="cw-subline">UTF-8, comma-separated · 4,000 records / 580 KB per file · 8,000 records / 1.4 MB per package.</p>}
      <label className="cw-check"><input type="checkbox" checked={consent} disabled={busy || Boolean(drop && !drop.files)} onChange={(e) => { setConsent(e.target.checked); clearFeedback(); }} /> <span>{mode === "private" ? "I’m authorized to use these records, all amounts are in TRY, and I’ve removed personal data and credentials." : "These are synthetic test records and all amounts are in TRY."}</span></label>
      <button type="button" className="en-btn en-btn-plain cw-validate" disabled={busy || !hasFiles || !consent} onClick={verify}><FileCheck2 size={16} aria-hidden="true" /> {stage === "validate" ? "Validating…" : "Validate files"}</button>
      {error && <p role="alert" className="cw-notice cw-notice-error">{error}</p>}
      {result && <div className="cw-notice cw-intake-result"><Check size={16} aria-hidden="true" /><p role="status">{result.message}</p>{result.payoutHref ? <Link prefetch={false} className="en-btn en-btn-sm en-btn-green" href={result.payoutHref}>Open payout review <ArrowRight size={14} aria-hidden="true" /></Link> : <a className="en-inline" href={practice ? "#close-result" : "#report"}>{practice ? "View payout review" : "View report"}</a>}</div>}
      {review && <div className="cw-review"><div role="status"><strong>{review.proof.added ? "Validation passed. Nothing has been saved." : "No new records to apply."}</strong><p>{enInt(review.proof.added)} new · {enInt(review.proof.duplicates)} duplicates · {enInt(review.proof.afterEvents)} total after {practice ? "practice apply" : "import"}{mode === "private" ? ` · checked against v${review.proof.baseVersion}` : ""}</p></div>
        {review.proof.added > 0 && <><ul aria-label="New records by type">{Object.entries(review.proof.byKind).filter(([, n]) => n > 0).map(([kind, n]) => <li key={kind}><span>{customerFileLabels[kind as LedgerKind].label}</span><strong>{enInt(n)}</strong></li>)}</ul>
          {payout && <p className="cw-payout-next"><strong>First payout to review:</strong> {customerChannels[payout.channel]} · {payout.id} · {batchEnglish[payout.status]}<small>After {practice ? "practice apply" : "approval"} · v{payout.version} through {enDate(payout.to)}</small></p>}
          <button type="button" disabled={busy} className="en-btn en-btn-green" onClick={save}>{stage === "apply" ? "Applying…" : practice ? "Apply sample and open payout" : local ? "Show test report" : "Apply import"}<ArrowRight size={16} aria-hidden="true" /></button></>}
      </div>}
    </div>
  </section>;
}
