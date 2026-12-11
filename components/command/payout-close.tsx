"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Printer, X } from "lucide-react";
import { batchEnglish, customerChannels, enDate, enInt, enMoney } from "@/lib/customer";
import { payoutCloseRules, type CloseSheet } from "@/lib/command/payout-close";
import { ledgerRules } from "@/lib/ledger/model";

const countText = (count: number, singular: string) => `${enInt(count)} ${singular}${count === 1 ? "" : "s"}`;

function CloseSheetDialog({ sheet, close }: { sheet: CloseSheet; close: () => void }) {
  const id = useId(), dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    heading.current?.focus({ preventScroll: true });
  }, []);
  const { mode, scope, difference, status, amounts, missing, unresolvedLines, next } = sheet;
  return createPortal(<dialog className="sig-close-dialog" ref={dialog} aria-labelledby={id} onClose={close}>
    <div className="sig-close-tools"><p>Only the sheet below prints. Share it only with authorized recipients.</p><div className="sig-actions">
      <button className="en-btn en-btn-sm en-btn-green" type="button" onClick={() => window.print()}><Printer size={16} aria-hidden="true" /> Print / Save PDF</button>
      <button className="en-btn en-btn-sm en-btn-plain" type="button" onClick={() => dialog.current?.close()}><X size={16} aria-hidden="true" /> Close preview</button>
    </div></div>
    <article className="sig-close-sheet">
      <header className="sig-sheet-head"><div><p className="en-kicker">MERIDIAN / PAYOUT HANDOFF</p><h2 id={id} ref={heading} tabIndex={-1}>Payout close sheet</h2><p className="sig-sheet-ref">{customerChannels[sheet.channel]} · <strong>{sheet.id}</strong></p></div><span className="en-chip">{mode === "private" ? "Private workspace" : "Synthetic only"}</span></header>
      <dl className="sig-sheet-basis">
        <div><dt>Ledger version</dt><dd>{difference ? `v${difference.baseline} → v${scope.version}` : `v${scope.version}`}</dd></div>
        <div><dt>Records through (UTC)</dt><dd><time dateTime={scope.to}>{enDate(scope.to)}</time></dd></div>
        <div><dt>Review status</dt><dd>{batchEnglish[status]}</dd></div>
      </dl>
      {difference && <section className="sig-sheet-section sig-sheet-change" aria-labelledby={`${id}-change`}>
        <h3 id={`${id}-change`}>Since the earlier version</h3><p><strong>{difference.headline}</strong></p>
        <p>{countText(difference.payoutRows, "added payout row")} · {countText(difference.linkedRows, "newly linked record")}{difference.outside > 0 && <> · {countText(difference.outside, "payout row")} excluded after the cutoff</>}.</p>
      </section>}
      <table className={`sig-sheet-table${difference ? " sig-sheet-compared" : ""}`}>
        <caption>Recorded amounts (TRY)</caption>
        <thead><tr><th scope="col">Measure</th>{difference && <th scope="col">v{difference.baseline}</th>}<th scope="col">v{scope.version}</th>{difference && <th scope="col">Change</th>}</tr></thead>
        <tbody>{amounts.map(({ label, earlier, current, change }, i) => <tr className={i >= 3 ? "sig-recheck-stage" : undefined} key={label}>
          <th scope="row">{label}</th>{difference && <td>{enMoney(earlier ?? null)}</td>}<td>{enMoney(current)}</td>{difference && <td>{earlier === null && current !== null ? "New evidence" : <>{change != null && change > 0 ? "+" : ""}{enMoney(change ?? null)}</>}</td>}
        </tr>)}</tbody>
      </table>
      <p className="sig-sheet-note">A dash means unavailable, not zero. Do not add the two stage differences.</p>
      <div className="sig-sheet-checks">
        <section className="sig-sheet-section" aria-labelledby={`${id}-missing`}><h3 id={`${id}-missing`}>Missing evidence &amp; open lines</h3>
          {missing.length ? <ul>{missing.map((name) => <li key={name}>{name} not recorded</li>)}</ul> : <p>All three payout stages have records.</p>}
          <p>{unresolvedLines ? `${enInt(unresolvedLines)} unresolved ${unresolvedLines === 1 ? "statement line" : "statement lines"}.` : "No unresolved statement lines in this cut."}</p>
        </section>
        <section className="sig-sheet-section" aria-labelledby={`${id}-next`}><h3 id={`${id}-next`}>Next check</h3><p>{next}</p></section>
      </div>
      <footer className="sig-sheet-foot"><p>For review only. Not proof of loss, receipt, or recovery. Nothing was filed or changed.</p><p>{payoutCloseRules} · {ledgerRules}</p></footer>
    </article>
  </dialog>, document.body);
}

export function CloseSheetButton({ sheet, disabled = false, label = "Preview close sheet" }: { sheet: CloseSheet; disabled?: boolean; label?: string }) {
  const [opened, setOpened] = useState<CloseSheet | null>(null), trigger = useRef<HTMLButtonElement>(null);
  return <><button ref={trigger} className="en-btn en-btn-sm en-btn-plain" type="button" disabled={disabled} onClick={() => setOpened(sheet)}><FileText size={16} aria-hidden="true" /> {label}</button>
    {opened && <CloseSheetDialog sheet={opened} close={() => { setOpened(null); trigger.current?.focus({ preventScroll: true }); }} />}
  </>;
}
