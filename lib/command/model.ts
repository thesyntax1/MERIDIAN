import type { Channel } from "../commerce";
import type { Page } from "../ledger/contracts";
import type { ExpectedKind, Origin } from "../ledger/model";
import type { BatchSummary } from "../ledger/reconcile";
import type { GuardBasis, GuardPosition } from "./guard";

import type { RunwaySummary } from "./runway";

export const commandRules = "MERIDIAN-COMMAND-1";
export const laneCodes: Record<Channel, string> = { Trendyol: "ty", Hepsiburada: "hb", "Web mağazası": "web" };
export const casePattern = /^recovery:(ty|hb|web):[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/;
export const taskPattern = /^(?:(?:recovery|guard|cost):(ty|hb|web):|stock:plan:|purchase:open:|cash:runway:)[A-Za-z0-9][A-Za-z0-9_.-]{0,159}$/;
export const recoveryFilters = ["all", "shortfall", "missing", "rows"] as const;
export const taskFilters = ["inbox", "snoozed", "closed"] as const;
export const focuses = ["balanced", "cash", "margin", "supply"] as const;
export const taskStates = ["open", "snoozed", "done", "dismissed"] as const;
export type RecoveryFilter = typeof recoveryFilters[number];
export type TaskFilter = typeof taskFilters[number];
export type Focus = typeof focuses[number];
export type TaskState = typeof taskStates[number];
export type DeskQuery = { recoveryFilter: RecoveryFilter; recoveryPage: number; taskFilter: TaskFilter; taskPage: number; focus: Focus; product: string };
export const initialDesk: DeskQuery = { recoveryFilter: "all", recoveryPage: 1, taskFilter: "inbox", taskPage: 1, focus: "balanced", product: "" };
export type TaskSource =
  | { type: "recovery"; key: string; version: number; to: string }
  | { type: "guard"; position: GuardPosition }
  | { type: "cost"; sku: string; channel: Channel; version: number; from: string; to: string }
  | { type: "stock"; sku: string; plan: string | null }
  | { type: "purchase"; sku: string; order: string; revision: number }
  | { type: "runway"; scenario: string; day: string | null; evidence: boolean };
export type Task = {
  key: string; source: TaskSource; title: string; subject: string; why: string; next: string;
  confidence: "compared" | "model" | "missing" | "recorded";
  impact: number | null; urgency: number; due: string | null;
};
export type Signal = { task: Task; material: unknown[] };
export type Fingerprinted = { task: Task; fingerprint: string };
export type Decision = Fingerprinted & { revision: number; status: TaskState; until: string | null; note: string; at: string };
export type Priority = { impact: number; urgency: number; confidence: number; goal: number; score: number };
export type TaskItem = Fingerprinted & { state: TaskState | "inactive"; changed: boolean; until: string | null; revision: number; last: Decision | null; priority: Priority };
export type TaskEdit = { action: "task"; key: string; revision: number; fingerprint: string; status: TaskState; until: string | null; note: string; requestId: string };
export type GuardPin = { action: "guard"; position: GuardPosition; revision: number; requestId: string };
export type DeskEdit = TaskEdit | GuardPin;

export type RecoveryCase = BatchSummary & { key: string; version: number; to: string; shortfall: boolean; missing: boolean; reviewRows: boolean; impact: number | null };
export type RecoverySummary = { cases: number; comparablePlatform: number; comparableBank: number; platformBelow: number | null; bankBelow: number | null; missing: number; rowReview: number };
export type ReviewScope = { key: string; version: number; to: string };
export const statementLineFilters = ["all", "lower", "higher", "unpaired", "issues"] as const;
export type StatementLineFilter = typeof statementLineFilters[number];
export type StatementBridge = { lower: number | null; higher: number | null; net: number | null; offset: number | null; counts: Record<StatementLineFilter, number> };
export type ReviewLocation = ReviewScope & { linePage: number; proofPage: number; lineFilter?: StatementLineFilter };
export type ReviewLine = { key: string; reference: string; order: string | null; sourceKind?: ExpectedKind; sourceId?: string;
  expected: number | null; posted: number | null; delta: number | null; paired: boolean; group: string; issues: string[] };
export type ReviewRecord = { key: string; kind: string; reference: string; on: string; order: string | null; amount: number; origin: Origin; version: number };
export type ReviewReason = { label: string; lines: number; delta: number };
export type ReviewDetail = { item: RecoveryCase; from: string; reasons: ReviewReason[]; statement: StatementBridge; lineFilter: StatementLineFilter;
  lines: Page<ReviewLine>; records: Page<ReviewRecord>; orders: string[]; orderCount: number; checks: string[] };
export type CommandDesk = {
  today: string; head: number; to: string | null; stock: "ready" | "stale" | "absent"; purchaseCount: number; runway: RunwaySummary | null;
  recovery: Page<RecoveryCase>; recoveryTotals: RecoverySummary;
  tasks: Page<TaskItem>; counts: Record<TaskFilter, number>;
  bases: GuardBasis[]; basisCount: number; guardRevisions: Record<string, number>;
};
export class CommandError extends Error { constructor(message: string, readonly status = 400) { super(message); this.name = "CommandError"; } }
