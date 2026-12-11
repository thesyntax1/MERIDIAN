import { spreadsheetText } from "../csv";
import { controlHref } from "../control/query";
import type { DecisionBoundary } from "../decision/location";
import { tryText } from "../ledger/export";
import { reviewHref } from "./location";
import type { ReviewDetail } from "./model";

export function reviewCsv(detail: ReviewDetail, boundary: DecisionBoundary) {
  const { entry, events } = detail;
  const path = reviewHref(boundary, { id: entry.id, revision: entry.revision });
  const cell = (v: string | number | null | undefined) => typeof v === "string" ? spreadsheetText(v) : v ?? "";
  const prefix = [detail.basis.rules, boundary.demo ? "synthetic" : "private", entry.id, entry.title, entry.revision, entry.period.from, entry.period.to, entry.period.channel, path].map(cell).join(",");
  const rows = ["rule,source_mode,file_id,title,frozen_revision,from,to,channel,file_path,section,revision,action,state,version,checked_version,due,utc,actor_ref,key,count,amount_try,digest,control_rule,ledger_rule,source_path,note"];
  type Field = string | number | null | undefined;
  function add(head: Field[], amount: number | null, rest: Field[]) { rows.push(`${prefix},${head.map(cell).join(",")},${tryText(amount)},${rest.map(cell).join(",")}`); }
  for (const e of [...events].reverse()) {
    const tail = [e.revision, e.action, e.state, e.version, e.checkedVersion, e.due, e.at, e.actor];
    add(["journal", ...tail, null, null], null, [null, null, null, null, e.note]);
    if (!e.basis) continue;
    const source = controlHref("close", boundary, { scope: e.basis.scope });
    const totals = [
      ["recorded_result", null, e.basis.result], ["costs_missing", e.basis.costsMissing, null], ["bank_in_period", null, e.basis.bank],
      ["batches_total", e.basis.batches, null], ["batches_review", e.basis.batchesToReview, null], ["open_credits", e.basis.allocation.count, e.basis.allocation.credits], ["open_debits", e.basis.allocation.count, e.basis.allocation.debits],
    ] as const;
    const rules = [e.basis.control, e.basis.ledger];
    add(["basis", ...tail, "evidence_rows", e.basis.evidenceCount], null, [e.basis.digest, ...rules, source, null]);
    if (e.basis.priority) add(["basis", ...tail, "priority_batch", null], null, [null, ...rules,
      `${controlHref("close", boundary, { scope: e.basis.scope, batch: e.basis.priority })}#kontrol-dayanak`, null]);
    for (const [key, count, value] of totals) add(["summary", ...tail, key, count], value, [null, ...rules, source, null]);
    for (const c of e.basis.checks) add(["check", ...tail, c.key, c.count], c.amount, [null, ...rules, source, c.state]);
  }
  return { filename: `meridian-kontrol-dosyasi-${boundary.demo ? "ornek-" : ""}${entry.id.slice(0, 8)}-r${entry.revision}.csv`, csv: `\uFEFF${rows.join("\r\n")}\r\n` };
}
