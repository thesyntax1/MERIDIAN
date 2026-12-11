"use client";

import { useEffect, useRef, useState } from "react";
import { ChartNoAxesCombined, ClipboardList, Radar, RefreshCw, ShieldCheck } from "lucide-react";
import { enDate } from "@/lib/customer";
import type { GuardInput, GuardPosition } from "@/lib/command/guard";
import { initialDesk, type CommandDesk, type Decision, type DeskEdit, type DeskQuery, type ReviewDetail, type ReviewLocation, type ReviewScope, type TaskSource } from "@/lib/command/model";
import type { AgendaTransport } from "@/lib/command/agenda";
import type { TaskHistoryTransport } from "@/lib/command/history";
import type { PayoutComparisonTransport } from "@/lib/command/payout-comparison";
import type { RunwayPick, RunwayTransport } from "@/lib/command/runway";
import { CashRunway, type RunwayExample } from "./runway";
import { DailyView } from "./daily";
import { RecoveryView } from "./recovery";
import { GuardView } from "./guard";
import { err } from "./ui";

export type CommandTransport = {
  read: (query: DeskQuery, signal: AbortSignal) => Promise<CommandDesk>;
  detail: (pick: ReviewLocation, signal: AbortSignal) => Promise<ReviewDetail>;
  brief: (pick: ReviewLocation, signal: AbortSignal) => Promise<string>;
  statementLines: (scope: ReviewScope, signal: AbortSignal) => Promise<string>;
  runway: RunwayTransport;
  comparison: PayoutComparisonTransport;
  history: TaskHistoryTransport;
  agenda: AgendaTransport;
  save: (edit: DeskEdit, signal: AbortSignal) => Promise<{ saved: Decision; duplicate: boolean }>;
};
export const deskParams = (q: DeskQuery) => new URLSearchParams({ ...q, recoveryPage: String(q.recoveryPage), taskPage: String(q.taskPage) });
type Mode = "daily" | "recovery" | "guard" | "runway";
const modes = [
  { key: "daily", label: "Daily Command", copy: "Decide what to do next", icon: ClipboardList },
  { key: "recovery", label: "Money Recovery", copy: "Investigate payout evidence", icon: Radar },
  { key: "guard", label: "Profit Guard", copy: "Check a campaign price", icon: ShieldCheck },
  { key: "runway", label: "Cash Runway", copy: "Find a cash buffer gap", icon: ChartNoAxesCombined },
] as const;

export function DecisionDesk({ transport, owner, initial, example, cashExample, initialReview }: { transport: CommandTransport; owner?: string; initial?: CommandDesk; example?: GuardInput; cashExample?: RunwayExample; initialReview?: ReviewLocation }) {
  const [mode, setMode] = useState<Mode>(initialReview ? "recovery" : "daily"), [query, setQuery] = useState(initialDesk), [stamp, setStamp] = useState(0);
  const [data, setData] = useState<CommandDesk | null>(initial ?? null), [busy, setBusy] = useState(!initial), [failure, setFailure] = useState(""), [information, setInformation] = useState("");
  const [guardVisited, visitGuard] = useState(false), [runwayVisited, visitRunway] = useState(false);
  const [cashPick, setCashPick] = useState<{ pick: RunwayPick; turn: number }>();
  const [picked, setPicked] = useState<ReviewLocation | null>(initialReview ?? null), [restoring, setRestoring] = useState<{ stamp: number; position: GuardPosition } | undefined>();
  const lifetime = useRef<AbortController | null>(null), pending = useRef(false), jump = useRef(!!initialReview);
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => { const c = new AbortController(); lifetime.current = c; return () => c.abort(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    transport.read(query, controller.signal).then((d) => { if (!controller.signal.aborted) setData(d); }).catch((cause) => { if (!controller.signal.aborted) setFailure(err(cause)); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [query, stamp, transport]);
  useEffect(() => {
    if (jump.current) { jump.current = false; view.current?.focus(); }
  }, [mode]);
  function refresh(next?: DeskQuery) { setBusy(true); setFailure(""); if (next) setQuery(next); setStamp((x) => x + 1); }
  function open(next: Mode, focus = false) { if (next === mode) return; if (next === "guard") visitGuard(true); if (next === "runway") visitRunway(true); setInformation(""); jump.current = focus; setMode(next); }
  function openSource(source: TaskSource) {
    if (source.type === "recovery") { setPicked({ ...source, linePage: 1, proofPage: 1 }); open("recovery", true); }
    if (source.type === "runway") { setCashPick((p) => ({ turn: (p?.turn ?? 0) + 1, pick: { id: source.scenario, day: source.day, evidence: source.evidence } })); open("runway", true); }
    if (source.type === "guard") {
      setRestoring((r) => ({ stamp: (r?.stamp ?? 0) + 1, position: source.position }));
      const { sku, channel } = source.position;
      if (!data?.bases.some((b) => b.sku === sku && b.channel === channel)) refresh({ ...query, product: sku });
      open("guard", true);
    }
  }
  async function save(edit: DeskEdit) {
    if (!lifetime.current || lifetime.current.signal.aborted || pending.current) throw new Error("Another decision is being saved. Please wait.");
    const signal = lifetime.current.signal;
    pending.current = true; setInformation("");
    try {
      const response = await transport.save(edit, signal);
      if (!signal.aborted) {
        if (edit.action === "guard") setQuery((q) => ({ ...q, taskFilter: "inbox", taskPage: 1 }));
        setInformation(response.duplicate ? "That decision was already recorded." : edit.action === "guard" ? "Campaign follow-up pinned. Open Daily Command to work it." : `Decision recorded · revision ${response.saved.revision}.`);
        refresh();
      }
    } finally { pending.current = false; }
  }
  return <div className="en-wrap sig-workspace">
    <div className="sig-top"><nav className="sig-mode-nav" aria-label="Decision tools">{modes.map(({ key, label, copy, icon: Icon }) => <button type="button" key={key} aria-pressed={mode === key} onClick={() => open(key)}><span className="sig-mode-icon"><Icon size={19} aria-hidden="true" /></span><span><strong>{label}</strong><small>{copy}</small></span></button>)}</nav>
      <div className="sig-sync"><span>{data ? `${enDate(data.today)} · UTC` : "Checking workspace"}</span><button className="en-btn en-btn-sm en-btn-plain" type="button" disabled={busy} onClick={() => refresh()}><RefreshCw size={14} aria-hidden="true" /> Refresh desk</button></div></div>
    {busy && <p role="status" className="sig-note">{data ? "Refreshing the desk…" : "Reading your workspace records…"}</p>}
    {failure && <p className="sig-note sig-rose" role="alert">{failure}{data && " The last successful view is shown below; refresh to make changes."}</p>}
    {information && <p className="sig-note" role="status">{information}</p>}
    <div ref={view} role="group" tabIndex={-1} aria-busy={busy} aria-label={modes.find((m) => m.key === mode)!.label}>
      {data && (mode === "daily" ? <DailyView data={data} query={query} update={refresh} busy={busy || !!failure} owner={owner} save={save} openSource={openSource} history={transport.history} agenda={transport.agenda} go={(next) => open(next, true)} />
        : mode === "recovery" ? <RecoveryView data={data} query={query} update={refresh} selected={picked} choose={setPicked} focusSelected={!!initialReview && picked === initialReview} busy={busy || !!failure} owner={owner} load={transport.detail} brief={transport.brief} statementLines={transport.statementLines} comparison={transport.comparison} follow={() => open("daily", true)} />
        : null)}
      {data && guardVisited && <div hidden={mode !== "guard"}><GuardView key={restoring?.stamp ?? 0} data={data} product={query.product} search={(product) => refresh({ ...query, product })} example={example} restored={restoring?.position} busy={busy || !!failure} save={save} /></div>}
      {data && runwayVisited && <div hidden={mode !== "runway"}><CashRunway key={cashPick?.turn ?? 0} transport={transport.runway} today={data.today} head={data.head} owner={owner}
        sample={cashExample} pick={cashPick?.pick} updated={() => { setQuery((q) => ({ ...q, taskFilter: "inbox", taskPage: 1 })); refresh(); }} goDaily={() => open("daily", true)} /></div>}
    </div>
    <footer className="sig-workspace-foot"><span>{owner ? "Private workspace decisions are saved separately from ledger events." : "Synthetic records and temporary decisions only. Reload to reset. Nothing is uploaded."}</span><span>Decision support · No automatic disputes, price changes, or payments.</span></footer>
  </div>;
}
