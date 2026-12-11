import { faceAmount } from "../analysis/source";
import { spreadsheetText } from "../csv";
import type { DecisionBoundary } from "../decision/location";
import { tryText } from "../ledger/export";
import { differenceFilename, reviewEvidenceHref, reviewHref } from "./location";
import type { DifferenceRecord, ReviewDifference } from "./difference";

const columns = ["section", "key", "before_state", "after_state", "before_count", "after_count", "delta_count", "before_try", "after_try", "delta_try",
  "event_kind", "event_id", "event_on", "channel", "source_version", "source_file", "source_record", "change_kind", "reason", "batch_id", "batch_channel", "amount_try", "period_result_impact_try", "source_path"] as const;
type Cells = Partial<Record<typeof columns[number], string | number | null>>;
const cell = (value: string | number | null | undefined) => typeof value === "string" ? spreadsheetText(value) : value ?? "";

export function differenceCsv(view: ReviewDifference, rows: DifferenceRecord[], boundary: DecisionBoundary) {
  const { rules, file, pins, basis, compared } = view;
  const rev = "revision" in pins.target ? pins.target.revision : null;
  const comparePath = reviewHref(boundary, { ...pins, change: view.change, q: view.q });
  const savedPath = reviewHref(boundary, { id: file.id, revision: pins.revision });
  const targetPath = rev !== null ? reviewHref(boundary, { id: file.id, revision: rev }) : reviewEvidenceHref(boundary, compared.scope);
  const prefix = [rules, basis.rules, basis.control, basis.ledger, boundary.demo ? "synthetic" : "private", file.id, file.title,
    pins.revision, rev, basis.scope.version, compared.scope.version, file.period.from, file.period.to, file.period.channel,
    view.state, view.change, view.q, basis.digest, compared.digest, savedPath, targetPath, comparePath].map(cell).join(",");
  const csv = [["rule", "dossier_rule", "control_rule", "ledger_rule", "source_mode", "file_id", "title", "base_revision", "compared_revision", "base_version", "compared_version",
    "from", "to", "scope_channel", "comparison_state", "filter", "search", "base_digest", "compared_digest", "base_path", "compared_path", "comparison_path", ...columns].join(",")];
  function add(row: Cells) {
    csv.push(`${prefix},${columns.map((column) => {
      const value = row[column];
      return column.endsWith("_try") ? (typeof value === "number" ? tryText(value) : "") : cell(value);
    }).join(",")}`);
  }
  add({ section: "scope", key: "evidence_rows", before_count: basis.evidenceCount, after_count: compared.evidenceCount, delta_count: view.counts.all });
  for (const key of ["imported", "context", "filtered"] as const) add({ section: "scope", key, delta_count: key === "filtered" ? rows.length : view.counts[key] });
  for (const m of view.measures) add({ section: "measure", key: m.key, ...(m.unit === "try" ? { before_try: m.before, after_try: m.after, delta_try: m.delta }
    : { before_count: m.before, after_count: m.after, delta_count: m.delta }) });
  for (const { before, after } of view.controls) add({ section: "check", key: before.key, before_state: before.state, after_state: after.state,
    before_count: before.count, after_count: after.count, delta_count: before.count === null || after.count === null ? null : after.count - before.count,
    before_try: before.amount, after_try: after.amount, delta_try: before.amount === null || after.amount === null ? null : after.amount - before.amount });
  for (const { row, impact, change, reason, batch } of rows) {
    const { event: e, origin, version } = row;
    add({ section: "record", event_kind: e.kind, event_id: e.id, event_on: e.date, channel: e.channel, source_version: version, source_file: origin.file, source_record: origin.row,
      change_kind: change, reason, batch_id: batch?.id, batch_channel: batch?.channel, amount_try: faceAmount(e), period_result_impact_try: impact,
      source_path: reviewEvidenceHref(boundary, compared.scope, batch) });
  }
  return { kind: "csv" as const, filename: differenceFilename(pins, boundary), csv: `\uFEFF${csv.join("\r\n")}\r\n` };
}
