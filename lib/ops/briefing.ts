import type { CaseItem, CaseState, Finding, QueueView, Sources } from "./model";

export const briefingLimit = 5;
export type BriefingPriority = Pick<Finding, "key" | "domain" | "title" | "subject" | "severity" | "metric"> & Pick<CaseItem, "status" | "evidenceChanged">;
export type BriefingDecision = Pick<Finding, "key" | "domain" | "title" | "subject"> & { revision: number; status: CaseState; createdAt: string };
export type Briefing = {
  /** Istanbul day used for open purchase aging; it does not replace each source's own cutoff. */
  asOf: string;
  observedAt: string | null;
  counts: QueueView["counts"] & { active: number };
  sources: Sources;
  activeByDomain: QueueView["activeByDomain"];
  priorities: BriefingPriority[];
  decisions: BriefingDecision[];
};

/** Project the active queue in its existing evidence/urgency order, without decision notes or actor data. */
export function briefingFromQueue(activeQueue: QueueView, asOf: string, observedAt: string | null, decisions: BriefingDecision[]): Briefing {
  const { counts, sources } = activeQueue;
  return {
    asOf, observedAt, sources, activeByDomain: activeQueue.activeByDomain, counts: { ...counts, active: counts.open + counts.investigating + counts.waiting },
    priorities: activeQueue.items.items.filter((item) => item.status !== "resolved" && item.status !== "retired").slice(0, briefingLimit)
      .map(({ finding: { key, domain, title, subject, severity, metric }, status, evidenceChanged }) => ({ key, domain, title, subject, severity, metric, status, evidenceChanged })),
    decisions: decisions.slice(0, briefingLimit).map(({ key, domain, title, subject, revision, status, createdAt }) => ({ key, domain, title, subject, revision, status, createdAt })),
  };
}
