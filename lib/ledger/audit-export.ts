import { spreadsheetText as text } from "../csv";
import { auditRules, type AuditData, type AuditLane } from "./audit";
import { auditFindingTitle, auditNextCheck } from "./audit-presentation";
import { auditEvidenceHref } from "./audit-query";
import { tryText } from "./export";
import { ledgerRules } from "./model";

export function auditCsv(data: AuditData, lane: AuditLane | "all", boundary: { workspace: string } | { demo: true }) {
  const { scope, totals, items, followUp } = data;
  const demo = "demo" in boundary;
  const base = [auditRules, ledgerRules, demo ? "synthetic" : "private", lane, String(scope.version), scope.from, scope.to, text(scope.channel)];
  const rows = [["analysis_rules", "ledger_rules", "source_mode", "finding_filter", "ledger_version", "date_from", "cutoff", "scope_channel", "kind", "channel", "reference_id", "description",
    "reference_try", "observed_try", "difference_try", "count", "baseline_version", "baseline_cutoff", "baseline_bank_delta_try", "current_bank_delta_try", "evidence_path", "finding", "next_check"]];
  const add = (kind: string, channel: string, id: string, label: string, reference: number | null, observed: number | null, difference: number | null, count: number | null,
    extra?: { before?: string; date?: string; beforeGap?: number; afterGap?: number; href?: string; finding?: string; nextCheck?: string }) => {
    rows.push([...base, kind, text(channel), text(id), text(label), tryText(reference), tryText(observed), tryText(difference), count === null ? "" : String(count), extra?.before ?? "", extra?.date ?? "", tryText(extra?.beforeGap ?? null), tryText(extra?.afterGap ?? null), extra?.href ? text(extra.href) : "", extra?.finding ? text(extra.finding) : "", extra?.nextCheck ? text(extra.nextCheck) : ""]);
  };
  const negative = (amount: number | null) => amount === null ? null : -amount || 0;
  add("recorded_period", scope.channel, "", "Kayıtlı dönem sonucu; doğrulanmış net kâr değil", null, totals.result, null, totals.movements);
  add("unassigned_cost", scope.channel, "", "SKU ve siparişlere paylaştırılmadı; dönem sonucunda var", null, totals.unassigned, null, null);
  add("sku_deficit", scope.channel, "", "Negatif SKU sonuçları; diğer aşamalarla toplanmaz", null, null, negative(totals.skuDeficit), totals.comparableSkus);
  add("statement_below_total", scope.channel, "", "Ekstre − beklenen; yalnız negatifler", null, null, negative(totals.platformBelow), totals.comparablePlatform);
  add("bank_below_total", scope.channel, "", "Banka − ekstre; yalnız negatifler", null, null, negative(totals.bankBelow), totals.comparableBank);
  add("costed_line_total", scope.channel, "", "Kapsamda etkilenmiş ve maliyeti kayıtlı satış kalemi", null, null, null, totals.costedLines);
  add("cost_missing_total", scope.channel, "", "Kapsamda etkilenmiş ve ürün maliyeti kaydı olmayan satış kalemi", null, null, null, totals.missingCostLines);
  const link = (item: Parameters<typeof auditEvidenceHref>[2]) => auditEvidenceHref(scope, boundary, item);
  for (const item of items) if (lane === "all" || item.lane === lane) {
    const label = item.missing ?? `${item.title}${item.kind === "cost_missing" ? " · parçalı sonuç" : item.kind === "sku_loss" && !item.periodSales ? " · satışsız dönem hareketi" : ""}`;
    add(item.kind, item.channel, item.id, label, item.reference, item.observed, item.difference, item.count, { href: link(item), finding: auditFindingTitle(item), nextCheck: auditNextCheck(item) });
  }
  if (followUp) {
    const { baseline, excluded } = followUp;
    const first = { before: String(baseline.version), date: baseline.to };
    add("bank_follow_up_total", scope.channel, "", "Sonradan kaydedilen banka hareketi; geri kazanım kanıtı değil", null, null, followUp.netMovement, followUp.rows.length, first);
    add("changed_statement_excluded", scope.channel, "", "Ekstre değişti", null, null, null, excluded.changedStatement, first);
    add("older_bank_arrived_excluded", scope.channel, "", "Eski tarihli banka kaydı sonra eklendi", null, null, null, excluded.olderBankArrived, first);
    for (const row of followUp.rows) add("bank_follow_up", row.channel, row.batch, "İlk ve son banka tutarları; fark yeni hareket, tasarruf değil", row.beforeBank, row.afterBank, row.netMovement, row.movements,
      { ...first, beforeGap: row.beforeGap, afterGap: row.afterGap, href: link({ target: "batch", id: row.batch, channel: row.channel }) });
  }
  return `\uFEFF${rows.map((r) => r.join(",")).join("\r\n")}\r\n`;
}
