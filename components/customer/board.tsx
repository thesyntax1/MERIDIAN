"use client";

import Link from "next/link";
import { useId } from "react";
import { ChartNoAxesCombined, CircleDollarSign, Download, ListOrdered, Package, Table2 } from "lucide-react";
import { channels } from "@/lib/commerce";
import { batchEnglish, customerChannels, customerCsv, customerWindows, enDate, enInt, enMoney, type CustomerBoard, type CustomerSelection, type CustomerWindow } from "@/lib/customer";
import { ResultChart } from "./chart";

export function downloadText(name: string, value: string) {
  const url = URL.createObjectURL(new Blob([value], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const initialSelection: CustomerSelection = { days: 14, channel: "all" };
export type BoardMode = "synthetic" | "local-test" | "private";
export function ReportBoard({ board, mode, selection, setSelection, busy = false, exportDisabled = false, sourceHref }: { board: CustomerBoard; mode: BoardMode; selection: CustomerSelection; setSelection: (selection: CustomerSelection) => void; busy?: boolean; exportDisabled?: boolean; sourceHref?: string }) {
  const id = useId();
  const t = board.totals;
  const versionList = [...new Set([board.scope.version, ...board.history.map((h) => h.version)].filter((v) => v > 0))].sort((a, b) => b - a);
  const writableReport = !busy && !exportDisabled && board.eventsAtVersion > 0;
  const metrics = [
    { label: "Net sales", value: enMoney(t.net), icon: Package, note: "After discounts & posted refunds" },
    { label: "Recorded result", value: enMoney(t.result), icon: ChartNoAxesCombined, note: t.missing ? `${enInt(t.missing)} sales ${t.missing === 1 ? "line" : "lines"} missing product cost` : t.costed ? `${enInt(t.costed)} sales lines with cost evidence` : "From recorded movements only" },
    { label: "Orders", value: enInt(t.orders), icon: ListOrdered, note: t.units === null ? "No order evidence in scope" : `${enInt(t.units)} units sold in this window` },
    { label: "Bank observed", value: enMoney(t.bank), icon: CircleDollarSign, note: t.bank === null ? "No bank movement in this window" : "Separate from platform statements" },
  ];
  return <section className="cw-report" id="report" tabIndex={-1} aria-labelledby={`${id}-report`} aria-busy={busy}>
    <div className="cw-report-bar"><div><p className="en-kicker">REPORT / {mode === "private" ? "PRIVATE LEDGER" : mode === "local-test" ? "LOCAL TEST" : "SYNTHETIC"}</p><h2 id={`${id}-report`}>Commerce overview</h2><p className="cw-subline">{enDate(board.scope.from)} – {enDate(board.scope.to)} · TRY · {board.scope.version ? `version ${board.scope.version}` : "no saved version"}</p></div>
      <button type="button" className="en-btn en-btn-plain cw-export" disabled={!writableReport} onClick={() => downloadText(`meridian-${mode}-v${board.scope.version}-${board.scope.to}.csv`, customerCsv(board, mode))}><Download size={16} aria-hidden="true" /> Export visible report</button></div>
    <div className="cw-filters"><div className="cw-filter"><label htmlFor={`${id}-window`}>Window ending on last recorded day</label><select id={`${id}-window`} value={selection.days} onChange={(e) => setSelection({ ...selection, days: Number(e.target.value) as CustomerWindow })}>{customerWindows.map((days) => <option key={days} value={days}>Last {days} days</option>)}</select></div>
      <div className="cw-filter"><label htmlFor={`${id}-channel`}>Channel</label><select id={`${id}-channel`} value={selection.channel} onChange={(e) => setSelection({ ...selection, channel: e.target.value as CustomerSelection["channel"] })}>{(["all", ...channels] as const).map((c) => <option key={c} value={c}>{customerChannels[c]}</option>)}</select></div>
      {mode === "private" && versionList.length > 0 && <div className="cw-filter"><label htmlFor={`${id}-version`}>Ledger version</label><select id={`${id}-version`} value={selection.version ?? "latest"} onChange={(e) => setSelection({ ...selection, version: e.target.value === "latest" ? undefined : Number(e.target.value) })}><option value="latest">Latest (v{board.head})</option>{versionList.map((v) => <option key={v} value={v}>Version {v}</option>)}</select></div>}
      {busy && <span role="status" className="cw-subline">Updating report…</span>}
    </div>
    <div className="cw-metrics">{metrics.map(({ label, value, icon: Icon, note }) => <div className="cw-metric" key={label}><div><span>{label}</span><Icon size={17} aria-hidden="true" /></div><strong>{value}</strong><small>{note}</small></div>)}</div>
    {t.missing > 0 && <p className="cw-notice cw-notice-amber"><strong>Cost coverage is incomplete.</strong> Recorded result uses the costs and fees you have provided. It is not a verified profit figure.</p>}
    <div className="cw-panel cw-activity"><div className="cw-panel-head"><div><h3>Recorded result by posting date</h3><p>Only days with recorded result movements are shown. Bank observations do not change profit.</p></div><span className="en-chip">TRY</span></div><ResultChart data={board.chart} name={id} />
      {board.chart.length > 0 && <details className="cw-chart-data"><summary>Read daily values</summary><ul>{board.chart.map((row) => <li key={row.on}><span>{enDate(row.on)}</span><strong>{enMoney(row.result)}</strong></li>)}</ul></details>}
    </div>
    <div className="cw-panel" id="sku-activity"><div className="cw-panel-head"><div><h3>Sales &amp; costs by SKU</h3><p>{board.skuCount > board.skus.length ? `Showing ${board.skus.length} of ${enInt(board.skuCount)} SKUs by net sales` : `${enInt(board.skuCount)} SKUs in scope`}. Unassigned expenses are only in the overall result.</p></div><Table2 size={19} aria-hidden="true" /></div>
      {board.skus.length ? <div className="cw-table-wrap" role="region" aria-label="SKU report" tabIndex={0}><table className="cw-table"><caption className="en-sr">SKU-level sales and recorded result</caption><thead><tr><th scope="col">Product / SKU</th><th scope="col">Channel</th><th scope="col">Units</th><th scope="col">Net sales</th><th scope="col">Recorded result</th><th scope="col">Missing cost lines</th></tr></thead><tbody>{board.skus.map((s) => <tr key={`${s.channel}:${s.sku}`}><th scope="row">{s.product}<small>{s.sku}</small></th><td>{customerChannels[s.channel]}</td><td>{enInt(s.units)}</td><td>{enMoney(s.net)}</td><td>{enMoney(s.result)}</td><td>{enInt(s.missing)}</td></tr>)}</tbody></table></div> : <p className="cw-table-empty">No SKU activity in the selected scope.</p>}
    </div>
    <div className="cw-panel" id="payout-activity"><div className="cw-panel-head"><div><h3>Payout comparisons</h3><p>{board.batchCount > board.batches.length ? `Showing ${board.batches.length} of ${enInt(board.batchCount)} batches` : `${enInt(board.batchCount)} payout batches in scope`}. A dash means evidence is missing, not zero.</p></div><CircleDollarSign size={20} aria-hidden="true" /></div>
      {board.batches.length ? <div className="cw-table-wrap" role="region" aria-label="Payout report" tabIndex={0}><table className="cw-table"><caption className="en-sr">Expected, statement and bank amounts by payout batch</caption><thead><tr><th scope="col">Batch</th><th scope="col">Expected</th><th scope="col">Statement</th><th scope="col">Bank</th><th scope="col">Platform Δ</th><th scope="col">Bank Δ</th><th scope="col">Status</th></tr></thead><tbody>{board.batches.map((b) => <tr key={`${b.channel}:${b.id}`}><th scope="row">{b.id}<small>{customerChannels[b.channel]}</small></th><td>{enMoney(b.expected)}</td><td>{enMoney(b.posted)}</td><td>{enMoney(b.bank)}</td><td>{enMoney(b.platformDelta)}</td><td>{enMoney(b.bankDelta)}</td><td><span className={`en-chip${b.status === "amounts_equal" ? "" : " cw-chip-review"}`}>{batchEnglish[b.status]}</span></td></tr>)}</tbody></table></div> : <p className="cw-table-empty">No payout evidence in the selected scope.</p>}
    </div>
    {mode === "private" && board.history.length > 0 && <details className="cw-panel cw-history"><summary>Recent import receipts ({board.history.length})</summary><ol>{board.history.map((h) => <li key={h.version}><strong>Version {h.version}</strong> · {enDate(h.createdAt)} · {enInt(h.count)} added · {enInt(h.duplicates)} skipped<ul>{h.files.map((f) => <li key={f.kind}>{f.name} · {enInt(f.count)} records in file</li>)}</ul></li>)}</ol></details>}
    {sourceHref && !busy && <Link className="en-text-link" prefetch={false} href={sourceHref}>Open detailed ledger <span lang="tr">(Türkçe)</span></Link>}
    <p className="cw-subline">Calculation basis: {board.rules}. Export contains the summary and the SKU and payout rows shown above; money columns ending in <code>_minor</code> are integer kuruş.</p>
  </section>;
}
