import { scopedFactKey, scopedOrderKey, scopedOrderLineKey, sourceIntakeRules, type SourceFact, type SourceKind, type SourceLocation, type SourcePackage } from "./model";
import { sourceCurrencyDigits, type SourceCurrency } from "./money";

type Issue = { code: string; source: number; location: SourceLocation; kind?: SourceKind; currency?: SourceCurrency };
type Bucket = { kind: SourceKind; currency: SourceCurrency; records: number; minor: bigint | null };
const possibleIssues = 80;
const groupKey = (source: number, kind: SourceKind, currency: SourceCurrency) => `${source}:${kind}:${currency}`;
const factContent = ({ orderId, lineId, on, money }: SourceFact) => JSON.stringify([orderId, lineId, on, money.currency, money.canonical]);

function addBucket(target: Map<string, Bucket>, key: string, fact: SourceFact) {
  const { kind, money: { currency, minor } } = fact;
  const entry = target.get(key);
  if (!entry) { target.set(key, { kind, currency, records: 1, minor }); return; }
  entry.records++;
  entry.minor = minor === null || entry.minor === null ? null : minor + entry.minor;
}

/** Compare claimed independent controls. A pass is not evidence of completeness, ownership, or receipt of funds. */
export function checkSourcePackage({ sources, facts, controls }: SourcePackage) {
  const issues: Issue[] = [];
  let issueCount = 0;
  const issue = (diagnosis: Issue) => { issueCount++; if (issues.length < possibleIssues) issues.push(diagnosis); };
  const distinct = new Map<string, SourceFact>();
  let repeats = 0;
  for (const fact of facts) {
    const key = scopedFactKey(fact), previous = distinct.get(key);
    if (!previous) distinct.set(key, fact);
    else if (factContent(previous) === factContent(fact)) repeats++;
    else issue({ code: "conflicting_fact", source: fact.source.position, location: fact.location, kind: fact.kind, currency: fact.money.currency });
  }

  const buckets = new Map<string, Bucket>();
  const summaries = new Map<string, Bucket>();
  const groups = new Map<string, SourceFact>();
  const used = new Set<number>(), orders = new Set<string>();
  for (const fact of distinct.values()) {
    const { source, kind, location, orderId, lineId, money } = fact;
    const { currency } = money;
    const reportAt = { source: source.position, kind, currency, location };
    used.add(source.position);
    if (money.minor === null) issue({ code: "sub_minor_precision", ...reportAt, location: { ...location, field: "amount" } });
    if (kind === "order_line") orders.add(scopedOrderKey(source, orderId));
    else if (orderId) {
      const order = distinct.get(scopedOrderLineKey(source, orderId, lineId));
      if (!order) issue({ code: "missing_scoped_order_line", ...reportAt });
      else if (order.money.currency !== currency) issue({ code: "order_line_currency_mismatch", ...reportAt });
    }
    const group = groupKey(source.position, kind, currency);
    if (!groups.has(group)) groups.set(group, fact);
    addBucket(buckets, group, fact);
    addBucket(summaries, `${kind}:${currency}`, fact);
  }
  for (const source of sources) if (!used.has(source.position)) issue({ code: "empty_source", source: source.position, location: { sheet: "sources", row: source.position + 1 } });

  const expected = new Set<string>();
  let matched = 0;
  for (const control of controls) {
    const { kind, currency, location, source } = control;
    const reportAt = { source: source.position, kind, currency, location };
    const key = groupKey(source.position, kind, currency), actual = buckets.get(key);
    if (expected.has(key)) { issue({ code: "duplicate_control", ...reportAt }); continue; }
    expected.add(key);
    if (!actual) { issue({ code: "missing_records", ...reportAt }); continue; }
    if (actual.records !== control.records) issue({ code: "record_count_mismatch", ...reportAt, location: { ...location, field: "record_count" } });
    if (actual.minor !== null && actual.minor !== control.minor) issue({ code: "amount_mismatch", ...reportAt, location: { ...location, field: "total_minor" } });
    if (actual.records === control.records && actual.minor === control.minor) matched++;
  }
  for (const [key, { source, kind, money, location }] of groups) {
    if (!expected.has(key)) issue({ code: "missing_control", source: source.position, kind, currency: money.currency, location });
  }

  return { rules: sourceIntakeRules, status: issueCount ? "blocked" : "source_check_pass", authorizesIntake: false,
    sources: sources.map(({ position, target, market }) => ({ source: position, target, market })),
    records: { read: facts.length, distinct: distinct.size, repeats, orders: orders.size }, controls: { declared: controls.length, matched },
    // Never publish a partial total as verified, and never combine evidence types or currencies.
    totals: issueCount ? null : [...summaries.keys()].sort().map((key) => {
      const { kind, currency, records, minor } = summaries.get(key)!;
      return { kind, currency, minorDigits: sourceCurrencyDigits[currency], records, totalMinor: minor!.toString() };
    }), issueCount, issues } as const;
}
