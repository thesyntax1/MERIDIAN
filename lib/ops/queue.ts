import { compareText } from "../ledger/model";
import { paginate } from "../ledger/view";
import { opsRules, type CaseTail, type CaseItem, type Domain, type Fingerprinted, type QueueFilter, type QueueView, type Sources } from "./model";

const order = { critical: 0, high: 1, review: 2 } as const;

export function liveCase(current: Fingerprinted, last?: CaseTail): CaseItem {
  const evidenceChanged = !!last && current.fingerprint !== last.fingerprint;
  return { ...current, revision: last?.revision ?? 0, status: evidenceChanged ? "open" : last?.status ?? "open", evidenceChanged, updatedAt: last?.createdAt ?? null };
}

export function retiredCase(last: CaseTail): CaseItem {
  return { finding: last.finding, fingerprint: last.fingerprint, revision: last.revision, status: "retired", evidenceChanged: false, updatedAt: last.createdAt };
}

export function queue(current: Fingerprinted[], history: CaseTail[], sources: Sources, options: { filter: QueueFilter; domain: Domain | "all"; page: number }): QueueView {
  const last = new Map(history.map((event) => [event.finding.key, event]));
  const merged = current.map((signal) => {
    const previous = last.get(signal.finding.key);
    last.delete(signal.finding.key);
    return liveCase(signal, previous);
  }).concat([...last.values()].map(retiredCase));
  const counts: QueueView["counts"] = { open: 0, investigating: 0, waiting: 0, resolved: 0, retired: 0, critical: 0 };
  const activeByDomain: QueueView["activeByDomain"] = { finance: 0, stock: 0, cash: 0, purchase: 0 };
  for (const item of merged) {
    counts[item.status]++;
    if (item.status !== "resolved" && item.status !== "retired") {
      activeByDomain[item.finding.domain]++;
      if (item.finding.severity === "critical") counts.critical++;
    }
  }
  const selected = merged.filter((i) => (options.domain === "all" || i.finding.domain === options.domain) && (options.filter === "all" ||
    (options.filter === "active" ? i.status !== "resolved" && i.status !== "retired" : i.status === options.filter)));
  selected.sort((a, b) => {
    const urgency = order[a.finding.severity] - order[b.finding.severity];
    const am = a.finding.metric, bm = b.finding.metric;
    return urgency || (am && bm && am.unit === bm.unit ? Math.abs(bm.value) - Math.abs(am.value) : compareText(am?.unit ?? "", bm?.unit ?? "")) || compareText(a.finding.key, b.finding.key);
  });
  return { items: paginate(selected, options.page, 18), counts, activeByDomain, sources, rules: opsRules };
}
