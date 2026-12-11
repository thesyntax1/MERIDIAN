import { spreadsheetText } from "../csv";
import { tryText } from "../ledger/export";
import type { PlanPreview, SavedPlan } from "./model";

export function planCsv(plan: PlanPreview | SavedPlan) {
  const { report, source, digest, dataDigest } = plan;
  const id = "receipt" in plan ? plan.receipt.id : null;
  const head = ["rules", "plan_id", "inventory_revision", "package_sha256", "data_sha256", "as_of", "review_days", "percentile", "budget_try", "sku", "product", "state", "on_hand", "unit_cost_try", "lead_days", "new_order_eta", "observed_days", "missing_days", "censored_days", "incoming_in_horizon", "overdue_units", "first_projected_short", "early_short_units", "need_after_arrival", "pack", "minimum", "suggested_units", "quote_try", "basket_units", "basket_try", "unfunded_need", "model", "validation_windows", "horizon_mae_units"];
  const prefix = [report.rules, id ? spreadsheetText(id) : "", spreadsheetText(source.revision), id ? digest : "", id ? dataDigest : "", report.asOf, String(report.settings.reviewDays), String(report.settings.percentile), tryText(report.settings.budget)];
  const inbound = plan.files.find((p) => p.feed);
  const feed = inbound?.feed;
  if (feed) {
    head.push("inbound_source", "inbound_cut", "inbound_csv_sha256", "inbound_evidence_sha256", "inbound_excluded_lines");
  }
  const suffix = feed ? ["register", feed.cut, inbound.sha256, feed.evidenceSha256, feed.excluded] : [];
  const rows = report.rows.map((p) => [...prefix, spreadsheetText(p.sku), spreadsheetText(p.product), p.state, String(p.onHand), tryText(p.unitCost), String(p.lead), p.arrival, String(p.observedDays), String(p.missingDays), String(p.censoredDays), String(p.incomingWithin), String(p.overdue), p.firstShort ?? "",
    ...[p.earlyShort, p.afterArrivalNeed, p.policy.pack, p.policy.minimum, p.suggested].map((x) => x === null ? "" : String(x)), tryText(p.quote), p.funded === null ? "" : String(p.funded), tryText(p.spend), p.unfilled === null ? "" : String(p.unfilled), p.estimate?.model ?? "", p.estimate?.validationWindows ?? "", p.estimate?.horizonMae.toFixed(4) ?? "", ...suffix].join(","));
  return `\uFEFF${[head.join(","), ...rows].join("\r\n")}\r\n`;
}
