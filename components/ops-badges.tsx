import type { Finding, QueueState } from "@/lib/ops/model";
import { caseLabels, severityLabels } from "@/lib/ops/presentation";

export function CaseStatus({ state }: { state: QueueState }) {
  const [label, tone] = caseLabels[state];
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
export function CaseSeverity({ severity }: { severity: Finding["severity"] }) {
  const [label, tone] = severityLabels[severity];
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
