"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, FileUp, KeyRound, LockKeyhole, LogOut, ShieldCheck } from "lucide-react";
import { approvedPayoutHref, type ImportLink } from "@/lib/close-intake";
import type { WorkspaceIdentity } from "@/lib/contracts";
import type { CustomerBoard, CustomerSelection, CustomerSession } from "@/lib/customer";
import type { LedgerImportResult } from "@/lib/ledger/contracts";
import type { CashFocus, CashPreview } from "@/lib/cash/model";
import type { RunwaySaved, RunwayView } from "@/lib/command/runway";
import { agendaParams, type AgendaView } from "@/lib/command/agenda";
import { historyParams, type TaskHistory } from "@/lib/command/history";
import { comparisonParams, type PayoutComparison } from "@/lib/command/payout-comparison";
import { reviewParams } from "@/lib/command/statement-lines";
import type { CommandDesk, Decision, ReviewDetail } from "@/lib/command/model";
import { DecisionDesk, deskParams, type CommandTransport } from "../command/desk";
import { initialSelection, ReportBoard } from "./board";
import { CustomerRequestError, FileIntake, type IntakePreview } from "./intake";

const channelName = "meridian-workspace-session-v1";
const connectionError = "Couldn't reach the workspace. Check the connection and try again.";
const errText = (error: unknown) => error instanceof CustomerRequestError ? error.message : connectionError;
async function api<T>(path: string, signal: AbortSignal, body?: unknown, owner?: string): Promise<T> {
  const response = await fetch(`/api/customer/${path}`, { cache: "no-store", signal,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(owner ? { "X-Meridian-Workspace": owner } : {}) },
    ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new CustomerRequestError(response.status, data?.error ?? connectionError, data?.location);
  return data;
}

function WorkspaceHeading({ workspace, loading, signOut, command = false }: { workspace?: string; command?: boolean; loading?: boolean; signOut?: () => void }) {
  return <div className="cw-hero en-dark"><div className="en-wrap cw-hero-inner"><span className="en-chip en-chip-dark"><LockKeyhole size={13} aria-hidden="true" /> PRIVATE WORKSPACE</span>
    <h1>{workspace && command ? "Decision desk" : workspace ?? "Work with your own numbers."}</h1><p>{workspace ? command ? `${workspace} · Decisions use your saved workspace records, never the demo.` : "This ledger uses only records saved to your workspace. Demo and local test data are never added here." : "An invitation opens a blank ledger for approved sales, costs and payout files in TRY."}</p>
    {workspace && <div className="cw-actions">{command ? <Link href="/workspace" prefetch={false} className="en-btn en-btn-lime">Ledger &amp; imports <ArrowUpRight size={16} aria-hidden="true" /></Link> : <><a href="#import" className="en-btn en-btn-lime">Import records <ArrowDown size={16} aria-hidden="true" /></a><Link href="/workspace/command" prefetch={false} className="en-btn en-btn-invert">Daily Command <ArrowUpRight size={16} aria-hidden="true" /></Link></>}<button type="button" className="en-btn en-btn-invert" disabled={loading} onClick={signOut}>Sign out <LogOut size={16} aria-hidden="true" /></button></div>}
  </div></div>;
}

function DisabledWorkspace({ command = false }: { command?: boolean }) {
  return <><WorkspaceHeading /><div className="en-wrap cw-stack"><section className="cw-panel cw-access-off" aria-labelledby="access-title"><span className="cw-icon"><LockKeyhole size={22} aria-hidden="true" /></span><div><h2 id="access-title">Private access is off here</h2><p>Don't enter business records in this preview. Private sign-in and uploads are available only on an approved deployment. The public demo and test CSV lab are ready to try.</p><div className="cw-actions"><Link className="en-btn en-btn-green" href={command ? "/command-center" : "/demo"} prefetch={false}>Explore demo <ArrowRight size={16} aria-hidden="true" /></Link><Link className="en-btn en-btn-plain" href="/data-guide" prefetch={false}>Read the CSV guide</Link></div></div></section></div></>;
}

function AccountForm({ submit, busy, error }: { submit: (action: "sign-in" | "redeem", fields: Record<string, unknown>) => void; busy: boolean; error: string }) {
  const [mode, setMode] = useState<"sign-in" | "redeem">("sign-in");
  const isInvite = mode === "redeem";
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy) submit(mode, Object.fromEntries(new FormData(event.currentTarget)));
  }
  return <div className="en-wrap cw-account-grid"><section className="cw-panel cw-account" aria-labelledby="account-heading">
    <div className="cw-switch" role="group" aria-label="Workspace access mode"><button type="button" aria-pressed={!isInvite} disabled={busy} onClick={() => setMode("sign-in")}>Sign in</button><button type="button" aria-pressed={isInvite} disabled={busy} onClick={() => setMode("redeem")}>Use an invitation</button></div>
    <h2 id="account-heading">{isInvite ? "Set up your workspace" : "Sign in to Meridian"}</h2><p className="cw-subline">{isInvite ? "Use the email and one-time code your Meridian contact gave you." : "Use the email and password for your existing workspace."}</p>
    <form key={mode} onSubmit={onSubmit}><label>Email<input name="email" type="email" placeholder="you@example.com" autoComplete="email" required maxLength={254} disabled={busy} /></label>
      {isInvite && <label>Invitation code<input name="code" autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={43} maxLength={64} required disabled={busy} /></label>}
      <label>{isInvite ? "New password" : "Password"}<input name="password" type="password" autoComplete={isInvite ? "new-password" : "current-password"} required minLength={isInvite ? 12 : 1} maxLength={256} disabled={busy} /></label>
      {isInvite && <p className="cw-subline">At least 12 characters, up to 256 UTF-8 bytes.</p>}
      {error && <p role="alert" className="cw-notice cw-notice-error">{error}</p>}
      <button className="en-btn en-btn-green" type="submit" disabled={busy}><KeyRound size={16} aria-hidden="true" />{busy ? "Please wait…" : isInvite ? "Create workspace" : "Sign in"}</button>
    </form>
    <p className="cw-subline">No automatic password recovery or team invites in this release. If you need help, use your agreed onboarding contact.</p>
  </section><aside className="cw-account-aside"><div className="cw-icon"><ShieldCheck size={23} aria-hidden="true" /></div><h2>A clean starting point.</h2><p>After you sign in, validate a sales file. Check new records and duplicates, then apply your import to create a ledger version.</p><Link className="en-text-link" href="/data-guide" prefetch={false}>Prepare your CSV <ArrowRight size={16} aria-hidden="true" /></Link><Link className="en-text-link" href="/demo" prefetch={false}>Try synthetic figures first <ArrowRight size={16} aria-hidden="true" /></Link></aside></div>;
}

function PrivateLedger({ workspace, expired }: { workspace: WorkspaceIdentity; expired: () => void }) {
  const [selection, setSelection] = useState(initialSelection), [counter, setCounter] = useState(0);
  const [board, setBoard] = useState<CustomerBoard | null>(null), [busy, setBusy] = useState(true), [error, setError] = useState("");
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => { const c = new AbortController(); lifetime.current = c; return () => c.abort(); }, []);
  const request = useCallback(async <T,>(path: string, signal: AbortSignal, body?: unknown): Promise<T> => {
    try { return await api<T>(path, signal, body, workspace.id); }
    catch (err) { if (!signal.aborted && err instanceof CustomerRequestError && err.status === 401) expired(); throw err; }
  }, [workspace.id, expired]);
  useEffect(() => {
    const c = new AbortController();
    const q = new URLSearchParams({ days: String(selection.days), channel: selection.channel });
    if (selection.version) q.set("version", String(selection.version));
    request<CustomerBoard>(`ledger?${q}`, c.signal).then((data) => { if (!c.signal.aborted) setBoard(data); })
      .catch((err) => { if (!c.signal.aborted) setError(errText(err)); })
      .finally(() => { if (!c.signal.aborted) setBusy(false); });
    return () => c.abort();
  }, [counter, request, selection]);
  function reload(pick?: CustomerSelection) { setError(""); setBusy(true); if (pick) setSelection(pick); setCounter((n) => n + 1); }
  const empty = board?.head === 0;
  const sourceHref = board && !empty ? `/finans-defteri?${new URLSearchParams({ workspace: workspace.id, ...board.scope, version: String(board.scope.version) })}` : undefined;
  return <div className="en-wrap cw-stack">
    {error && <div className="cw-notice cw-notice-error"><p role="alert">{error} {board && "The report below is the last successful view."}</p><button type="button" className="en-btn en-btn-sm en-btn-plain" onClick={() => reload()}>Retry report</button></div>}
    {!board && busy && <p className="cw-notice" role="status">Loading your ledger…</p>}
    {empty && <section className="cw-panel cw-access-off"><span className="cw-icon"><FileUp size={21} aria-hidden="true" /></span><div><h2>Your ledger is empty</h2><p>Import a sales CSV below to see calculated results. No sample amounts appear in this workspace.</p></div></section>}
    {board && !empty && <ReportBoard board={board} mode="private" selection={selection} setSelection={reload} busy={busy} exportDisabled={!!error} sourceHref={sourceHref} />}
    <FileIntake mode="private" validate={async (files) => (await request<{ preview: IntakePreview }>("ledger", lifetime.current!.signal, { action: "preview", currency: "TRY", consent: true, files })).preview}
      apply={async (files, proof) => {
        const { baseVersion, digest } = proof, signal = lifetime.current!.signal;
        const { saved } = await request<{ saved: LedgerImportResult }>("ledger", signal, { action: "commit", currency: "TRY", consent: true, approve: true, files, baseVersion, digest });
        if (!signal.aborted) reload({ days: selection.days, channel: "all" });
        return { message: saved.receipt ? `Saved ${saved.receipt.count} records to version ${saved.version}. The report uses your workspace data.` : "No new records were added. This package was already recorded.",
          payoutHref: approvedPayoutHref(proof, saved, workspace.id) };
      }} />
  </div>;
}

function PrivateCommand({ workspace, expired, importLink }: { workspace: WorkspaceIdentity; expired: () => void; importLink?: ImportLink | "invalid" | null }) {
  const transport = useMemo<CommandTransport>(() => {
    async function read<T>(query: URLSearchParams | null, signal: AbortSignal, body?: unknown, path = "command") {
      try { return await api<T>(`${path}${query ? `?${query}` : ""}`, signal, body, workspace.id); }
      catch (err) { if (!signal.aborted && err instanceof CustomerRequestError && err.status === 401) expired(); throw err; }
    }
    return {
      read: async (q, signal) => (await read<{ desk: CommandDesk }>(deskParams(q), signal)).desk,
      detail: async (q, signal) => (await read<{ review: ReviewDetail }>(reviewParams(q), signal)).review,
      brief: async (q, signal) => (await read<{ brief: string }>(reviewParams(q, "brief"), signal)).brief,
      statementLines: async (scope, signal) => (await read<{ csv: string }>(reviewParams(scope, "csv"), signal)).csv,
      save: (body, signal) => read<{ saved: Decision; duplicate: boolean }>(null, signal, body),
      agenda: {
        read: async (pick, signal) => (await read<{ agenda: AgendaView }>(agendaParams(pick), signal)).agenda,
        calendar: async (scope, signal) => (await read<{ ics: string }>(agendaParams(scope, "ics"), signal)).ics,
      },
      history: {
        read: async (pick, signal) => (await read<{ history: TaskHistory }>(historyParams(pick, pick.page), signal)).history,
        csv: async (scope, signal) => (await read<{ csv: string }>(historyParams(scope, "csv"), signal)).csv,
      },
      comparison: {
        read: async (pick, signal) => (await read<{ comparison: PayoutComparison }>(comparisonParams(pick), signal)).comparison,
        csv: async (pick, signal) => (await read<{ csv: string }>(comparisonParams(pick, true), signal)).csv,
      },
      runway: {
        read: (id, signal) => read<RunwayView>(id ? new URLSearchParams({ scenario: id }) : null, signal, undefined, "cash-runway"),
        preview: async (input, signal) => (await read<{ preview: CashPreview }>(null, signal, { ...input, action: "preview", consent: true }, "cash-runway")).preview,
        save: (input, digest, signal) => read<RunwaySaved>(null, signal, { ...input, action: "save", consent: true, digest, approve: true }, "cash-runway"),
        track: async (id, revision, signal) => (await read<{ focus: CashFocus }>(null, signal, { action: "track", scenario: id, revision }, "cash-runway")).focus,
      },
    };
  }, [workspace.id, expired]);
  const review = importLink && importLink !== "invalid" && importLink.workspace === workspace.id ? importLink.review : undefined;
  return <>{importLink && !review && <div className="en-wrap cw-link-warning"><p role="status" className="cw-notice cw-notice-amber">This import review link is invalid or belongs to a different workspace. Your own decision desk is shown below.</p></div>}
    <DecisionDesk key={review ? `${review.key}:${review.version}:${review.to}` : "desk"} owner={workspace.id} transport={transport} initialReview={review} /></>;
}

function AccessGate({ command, importLink }: { command: boolean; importLink?: ImportLink | "invalid" | null }) {
  const [session, setSession] = useState<CustomerSession | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [readError, setReadError] = useState("");
  const reader = useRef<AbortController | null>(null), mutation = useRef<AbortController | null>(null), peer = useRef<BroadcastChannel | null>(null);
  const sync = useCallback((hide = false) => {
    if (mutation.current) return;
    reader.current?.abort();
    const controller = new AbortController(); reader.current = controller;
    if (hide) setSession(null);
    setReadError("");
    api<CustomerSession>("session", controller.signal).then((data) => { if (!controller.signal.aborted) setSession(data); })
      .catch((err) => { if (!controller.signal.aborted) { setSession(null); setReadError(errText(err)); } });
  }, []);
  const expired = useCallback(() => { setError("Your session or workspace changed. Sign in again before retrying."); sync(true); }, [sync]);
  useEffect(() => {
    if (typeof BroadcastChannel !== "undefined") {
      peer.current = new BroadcastChannel(channelName); peer.current.onmessage = () => { setError(""); sync(true); };
    }
    const visible = () => { if (document.visibilityState === "visible") sync(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) sync(true); };
    document.addEventListener("visibilitychange", visible); window.addEventListener("pageshow", restored); sync();
    return () => { reader.current?.abort(); mutation.current?.abort(); mutation.current = null; peer.current?.close(); peer.current = null; document.removeEventListener("visibilitychange", visible); window.removeEventListener("pageshow", restored); };
  }, [sync]);
  async function submit(action: "sign-in" | "redeem" | "sign-out", fields: Record<string, unknown> = {}) {
    if (mutation.current) return;
    reader.current?.abort();
    const controller = new AbortController(); mutation.current = controller;
    setBusy(true); setError("");
    if (action === "sign-out") setSession(null);
    try {
      const data = await api<CustomerSession>("session", controller.signal, { ...fields, action });
      if (!controller.signal.aborted) { setSession(data); peer.current?.postMessage("session-changed"); }
    } catch (err) {
      if (!controller.signal.aborted) {
        if (action === "sign-out") setReadError(`Sign-out wasn't confirmed. ${errText(err)}`);
        else setError(errText(err));
      }
    } finally { if (!controller.signal.aborted) { mutation.current = null; setBusy(false); } }
  }
  if (session?.enabled === false) return <DisabledWorkspace command={command} />;
  if (session?.workspace) return <><WorkspaceHeading workspace={session.workspace.name} signOut={() => submit("sign-out")} loading={busy} command={command} />{command ? <PrivateCommand key={session.workspace.id} workspace={session.workspace} expired={expired} importLink={importLink} /> : <PrivateLedger key={session.workspace.id} workspace={session.workspace} expired={expired} />}</>;
  return <><WorkspaceHeading />{session ? <AccountForm submit={submit} busy={busy} error={error} /> : <div className="en-wrap cw-stack"><div className="cw-notice" role={readError ? "alert" : "status"}>{readError || (busy ? "Signing out…" : "Checking private access…")}{readError && <button className="en-btn en-btn-sm en-btn-plain" onClick={() => sync(true)}>Retry</button>}</div></div>}</>;
}

export function CustomerWorkspace({ enabled, command = false, importLink }: { enabled: boolean; command?: boolean; importLink?: ImportLink | "invalid" | null }) { return enabled ? <AccessGate command={command} importLink={importLink} /> : <DisabledWorkspace command={command} />; }
