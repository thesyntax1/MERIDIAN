import { dateLabel, number, preciseMoney } from "../commerce";
import type { DecisionBoundary } from "../decision/location";
import { checkLabels, checkStates, type CloseBoard } from "./close";
import { controlHref } from "./query";

const amount = (n: number | null) => n === null ? "Dayanak yok" : preciseMoney(n);
export function closeMemo(board: CloseBoard, boundary: DecisionBoundary) {
  const { scope, profit, stages } = board;
  const date = (d: string) => dateLabel(d, true);
  return [`# Dönem kontrol fişi · Defter v${scope.version}`, "",
    `- Dönem: ${date(scope.from)} – ${date(scope.to)} (dahil)`, `- Kanal: ${scope.channel === "all" ? "Tüm kanallar" : scope.channel}`,
    `- Kaynak: ${boundary.demo ? "Sentetik örnek" : "Özel finans defteri"} · ${board.rules}`, `- Sabit kesim: ${controlHref("close", boundary, { scope })}`, "",
    "> Bu dosya bir inceleme özetidir. Dönemi kapatmaz, veri tamlığını, alacağı veya muhasebe onayını teyit etmez.", "",
    `- Kayıtlı sonuç: **${amount(profit.result)}**${profit.missingCostLines ? ` (${number(profit.missingCostLines)} maliyet eksiği)` : ""}`,
    `- Döneme işlenen banka: **${amount(board.bankInPeriod)}** · sonuçtan ayrı`, `- Hakedişler: ${number(board.batchCount)} · ${number(stages.consistent)} kayıtlı tutarı ve satırı tutarlı`, "",
    "| Kontrol | Durum | Gözlem |", "| --- | --- | --- |", ...board.checks.map((c) => `| ${checkLabels[c.key]} | ${checkStates[c.state]} | ${c.count === null ? "—" : number(c.count)}${c.amount === null ? "" : ` · ${amount(c.amount)}`} |`), "",
    `Dağıtımı açık, dönem içi kaynak: ${number(board.allocation.count)} · artı ${amount(board.allocation.credits)} · eksi ${amount(board.allocation.debits)}. İşaretler mahsup edilmemiştir.`, "",
    "Gider, dağıtım ve banka ayrı ölçülerdir. Satır ve dosya dayanakları için bu kesimin tam CSV’sini indirin.", ""].join("\n");
}
