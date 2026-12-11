import { calendarDate, calendarLine, calendarText, calendarTime } from "../calendar";
import { addDays } from "../commerce";
import { spreadsheetText as cell } from "../csv";
import { skuEvidenceHref, type DecisionBoundary } from "../decision/location";
import { priceChoices, priceFields, type PricePlan } from "../decision/price";
import { tryText } from "../ledger/export";
import { trialHref } from "./location";
import type { RecordedSku, TrialDetail } from "./model";

export function trialCsv(detail: TrialDetail, boundary: DecisionBoundary) {
  const { record: r, events, status, revision } = detail;
  const { basis, window, plan, model } = r;
  const prefix = [r.rules, r.ledgerRules, plan.rules, boundary.demo ? "synthetic" : "private", r.id, String(revision), status, cell(r.title), cell(basis.sku), cell(basis.channel),
    String(basis.version), basis.from, basis.to, window.from, window.to, window.review];
  const rows = [["rules", "baseline_ledger_rules", "model_rules", "source_mode", "decision_id", "revision", "status", "title", "sku", "channel", "baseline_version", "baseline_from", "baseline_to",
    "tracking_from", "tracking_to", "review_on", "kind", "metric", "unit", "value", "event_revision", "observed_version", "observed_rules", "timestamp", "note", "path"]];
  const add = (kind: string, metric: string, unit = "", value = "", extra: { event?: number; v?: number; rules?: string; time?: string; note?: string; path?: string } = {}) =>
    rows.push([...prefix, kind, metric, unit, value, extra.event?.toString() ?? "", extra.v?.toString() ?? "", extra.rules ?? "", extra.time ?? "", extra.note === undefined ? "" : cell(extra.note), extra.path ? cell(extra.path) : ""]);
  const evidence = skuEvidenceHref(basis, boundary, basis);
  add("context", "hypothesis", "", "", { note: r.hypothesis, path: trialHref({ ...boundary, trial: r.id }) });
  add("scenario_not_actual", "selected_plan", "", plan.choice);
  add("scenario_not_actual", "goal", "TRY", tryText(plan.input.volumes.goal));
  if (model.delta !== null) add("scenario_not_actual", "base_b_minus_a", "TRY", tryText(model.delta));
  for (const key of ["a", "b"] as const) {
    const source = plan.input[key], projection = model[key];
    if (!source || !projection) continue;
    for (const field of Object.keys(priceFields) as (keyof PricePlan)[]) {
      const rate = priceFields[field].kind === "rate";
      add("scenario_not_actual", `${key}_${field}`, rate ? "basis_points" : "TRY", rate ? String(source[field]) : tryText(source[field]));
    }
    for (const volume of priceChoices) {
      const stats = projection.quantities[volume];
      add("scenario_not_actual", `${key}_${volume}_units`, "units", String(stats.units));
      add("scenario_not_actual", `${key}_${volume}_result`, "TRY", tryText(stats.earnings));
    }
    for (const metric of ["breakEvenPrice", "targetPrice", "breakEvenUnits", "targetUnits"] as const) {
      const threshold = projection[metric], money = metric.endsWith("Price");
      add("scenario_not_actual", `${key}_${metric}`, money ? "TRY" : "units", threshold.value === null ? "" : money ? tryText(threshold.value) : String(threshold.value),
        { note: threshold.value === null ? "unreachable" : threshold.outside ? "outside_model" : "" });
    }
  }
  const observed = (kind: string, data: RecordedSku | null, path: string, v: number, rules: string) => {
    const put = (metric: keyof RecordedSku, unit: string) => add(kind, metric, unit,
      unit === "TRY" ? tryText(data?.[metric] ?? null) : data ? String(data[metric]) : "", { path, v, rules });
    for (const n of ["result", "netSales", "meanPrice"] as const) put(n, "TRY");
    for (const n of ["sold", "returned", "costed", "missingCost", "movements"] as const) put(n, n === "sold" || n === "returned" ? "units" : "records");
  };
  observed("baseline_actual", r.baseline, evidence, basis.version, r.ledgerRules);
  const measured = events.find((e) => e.action === "measure")?.measurement;
  if (measured) {
    const path = measured.result ? skuEvidenceHref({ channel: basis.channel, from: window.from, to: window.to, version: measured.version }, boundary, basis) : "";
    observed("frozen_actual", measured.result, path, measured.version, measured.rules);
    add("comparison", "observed_difference", "TRY", tryText(measured.delta), { v: measured.version, rules: measured.rules, time: measured.assessedOn, note: measured.comparison, path });
    add("comparison", "source_through", "date", measured.sourceThrough, { v: measured.version, rules: measured.rules, note: "recency_not_coverage" });
  }
  for (const e of [...events].reverse()) add("journal", e.action, "", e.status, { event: e.revision, v: e.measurement?.version, rules: e.measurement?.rules, time: e.at, note: e.note });
  return `\uFEFF${rows.map((r) => r.join(",")).join("\r\n")}\r\n`;
}

/** One local all-day entry. No account lookup, attendee, external scheduling, or auto-updates. */
export function trialIcs(detail: TrialDetail, demo: boolean) {
  const { record: r, events, revision } = detail;
  if (detail.status !== "tracking") throw new Error("Takvim dosyası yalnız açık takipler için hazırlanır.");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//MERIDIAN//Karar Defteri//TR", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    `UID:decision-${r.id}@meridian.local`, `DTSTAMP:${calendarTime(events[0].at)}`, `SEQUENCE:${revision}`,
    `DTSTART;VALUE=DATE:${calendarDate(r.window.review)}`, `DTEND;VALUE=DATE:${calendarDate(addDays(r.window.review, 1))}`,
    `SUMMARY:${calendarText(`${demo ? "Örnek " : ""}Karar incelemesi: ${r.title}`)}`,
    `DESCRIPTION:${calendarText(`${r.basis.sku} · ${r.basis.channel}\nTakip: ${r.window.from} – ${r.window.to}. İnceleme günü; mağazaya değişiklik gönderilmez. Bu etkinlik otomatik güncellenmez.`)}`,
    "END:VEVENT", "END:VCALENDAR"].map(calendarLine).join("\r\n") + "\r\n";
}
