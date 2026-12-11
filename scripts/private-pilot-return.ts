import { isDeepStrictEqual } from "node:util";
import { readCsv } from "../lib/csv";
import type { LedgerScope } from "../lib/ledger/contracts";
import { ledgerNames } from "../lib/ledger/input";
import { identifierPattern, isLedgerDate, ledgerKinds, ledgerRules, type LedgerKind } from "../lib/ledger/model";
import { accessUuid } from "../server/customer-access";
import { sha256 } from "./pilot-io";
import { PilotBlocked, requirePilot } from "./private-pilot-guard";
import type { PilotApp } from "./private-pilot-runtime";

const rule = "MERIDIAN-SYNTHETIC-FINANCE-RETURN-1";
export const returnCut = Object.freeze({ channel: "Trendyol", currency: "TRY", version: 1, from: "2024-11-06", to: "2024-11-17" });
// These controls come from the synthetic input schedule, not the returned summary or a call to the report engine.
const payouts = [
  { id: "TY-1114-A", cents: [81325, 79635, 79235, -1690, -400], observations: [5, 6, 2], sourceRows: 5, comparisons: 6, status: "platform_gap" },
  { id: "TY-1116-B", cents: [46000, 46000, 46000, 0, 0], observations: [6, 5, 1], sourceRows: 6, comparisons: 5, status: "line_review" },
  { id: "TY-1117-C", cents: [15000, 15000, null, 0, null], observations: [3, 3, 0], sourceRows: 3, comparisons: 3, status: "missing_bank" },
] as const;
const batchIds = Object.freeze(payouts.map(({ id }) => id));
const returnMembers = ["batches.csv", "TY-1114-A.csv", "TY-1116-B.csv", "TY-1117-C.csv"] as const;
type Member = typeof returnMembers[number];
export type ReturnFiles = Readonly<Record<Member, string>>;
export type ReturnPermit = Readonly<{ workspaceId: string; cut: Readonly<LedgerScope & { currency: "TRY" }>; batches: readonly string[] }>;
type Login = { cookie: string; workspace: string };
export const returnByteLimit = 96_000;
const memberByteLimit = 16_384;
const readKinds = ["allocation", "statement", "transfer"] as const;
const prefix = ["rules", "version", "date_from", "as_of", "channel", "batch_id"];
const stages = ["expected_try", "statement_try", "bank_try"];
const summaryHeader = [...prefix, "first_record_on", "last_record_on", "status", ...stages,
  "statement_minus_expected_try", "bank_minus_statement_try", "source_issues", "allocations", "statement_rows", "bank_rows"];
const evidenceHeader = [...prefix, "level", "kind", "event_id", "date", ...stages, "statement_delta_try", "bank_delta_try", "state_or_issues",
  "record_amount_try", "first_version", "file", "record", "normalized_event_kurus"];

type ReturnError = "return_scope_mismatch" | "return_packet_mismatch" | "return_control_mismatch";
function check(pass: unknown, code: ReturnError): asserts pass {
  if (!pass) throw new PilotBlocked(code, {
    return_scope_mismatch: "The synthetic return needs approval for the exact workspace and cut.",
    return_packet_mismatch: "The synthetic return packet does not match its approved scope, members or delivery seal.",
    return_control_mismatch: "The returned evidence does not match the independent three-payout controls.",
  }[code]);
}
const control = (pass: unknown) => check(pass, "return_control_mismatch");

// The caller uses the login from the local synthetic scenario. This is not a real grant or role.
export function syntheticReturnPermit(workspaceId: string): ReturnPermit {
  check(accessUuid(workspaceId), "return_scope_mismatch");
  return Object.freeze({ workspaceId, cut: returnCut, batches: batchIds });
}

export function encodeReturnPacket(permit: ReturnPermit, files: ReturnFiles) {
  const members = returnMembers.map((name) => ({ name, bytes: Buffer.byteLength(files[name]), sha256: sha256(files[name]), csv: files[name] }));
  return JSON.stringify({ rule, scope: { workspaceId: permit.workspaceId, cut: returnCut, batches: batchIds }, members }) + "\n";
}

function csvRows(text: string, columns: string[]) {
  let parsed: string[][];
  try { parsed = readCsv(text, { maxBytes: memberByteLimit, maxRecords: 64 }); }
  catch { throw new PilotBlocked("return_control_mismatch", "A returned CSV could not be read in the reviewed format."); }
  const [header, ...rows] = parsed;
  control(isDeepStrictEqual(header, columns) && rows.length > 0);
  return rows.map((row) => {
    control(row.length === columns.length && isDeepStrictEqual(row.slice(0, 5), [ledgerRules, String(returnCut.version), returnCut.from, returnCut.to, returnCut.channel]));
    return Object.fromEntries(columns.map((column, i) => [column, row[i]]));
  });
}

function kurus(value: string): number | null {
  if (value === "") return null;
  control(/^-?(?:0|[1-9]\d{0,8})\.\d{2}$/.test(value));
  return Number(value.replace(".", ""));
}
const values = (row: Record<string, string>, deltaNames: readonly string[]) => [...stages, ...deltaNames].map((name) => kurus(row[name]));

function readEvidence(file: string, target: typeof payouts[number]) {
  const rows = csvRows(file, evidenceHeader);
  const [summary, ...evidence] = rows;
  control(rows.every((row) => row.batch_id === target.id) && summary.level === "batch" && summary.state_or_issues === target.status &&
    isDeepStrictEqual(values(summary, ["statement_delta_try", "bank_delta_try"]), target.cents));
  const totals: (number | null)[] = [null, null, null], counts = [0, 0, 0], keys = new Set<string>();
  let comparisons = 0, sources = 0;
  for (const row of evidence) {
    if (row.level === "source_comparison") { comparisons++; continue; }
    const kind = row.kind as LedgerKind, no = Number(row.record);
    control((row.level === "batch_record" || row.level === "source_record") && ledgerKinds.includes(kind) &&
      identifierPattern.test(row.event_id) && isLedgerDate(row.date) && row.date >= returnCut.from && row.date <= returnCut.to &&
      row.first_version === String(returnCut.version) && row.file === ledgerNames[kind] && /^[1-9]\d{0,3}$/.test(row.record) && no >= 2 && no <= 4_001);
    const key = `${row.kind}:${row.event_id}`;
    control(!keys.has(key)); keys.add(key);
    // Read the normalized row cross-reference without applying it to a ledger or interpreting context rows as payments.
    let event: { kind?: unknown; id?: unknown; date?: unknown; channel?: unknown; batchId?: unknown; amount?: unknown } | null;
    try { event = JSON.parse(row.normalized_event_kurus); }
    catch { throw new PilotBlocked("return_control_mismatch", "A returned evidence row no longer matches its normalized record."); }
    check(event && event.kind === row.kind && event.id === row.event_id && event.date === row.date && event.channel === returnCut.channel, "return_control_mismatch");
    if (row.level === "source_record") { sources++; continue; }
    const stage = readKinds.indexOf(kind as typeof readKinds[number]);
    const amount = kurus(row.record_amount_try);
    check(stage >= 0 && event.batchId === target.id && amount !== null && event.amount === amount, "return_control_mismatch");
    // Null is retained unless there is an actual observation, including when an observed amount is zero.
    totals[stage] = (totals[stage] ?? 0) + amount;
    counts[stage]++;
  }
  control(comparisons === target.comparisons && sources === target.sourceRows && isDeepStrictEqual(counts, target.observations) &&
    isDeepStrictEqual(totals, target.cents.slice(0, 3)));
  return { evidenceRows: keys.size, bank: totals[2] };
}

export function inspectReturnPacket(raw: string, permit: ReturnPermit) {
  check(accessUuid(permit.workspaceId) && isDeepStrictEqual(permit, syntheticReturnPermit(permit.workspaceId)), "return_scope_mismatch");
  check(Buffer.byteLength(raw) <= returnByteLimit, "return_packet_mismatch");
  let data: { members?: unknown } | null;
  try { data = JSON.parse(raw); }
  catch { throw new PilotBlocked("return_packet_mismatch", "The synthetic return envelope could not be read."); }
  const members = data?.members;
  check(Array.isArray(members) && members.length === returnMembers.length, "return_packet_mismatch");
  const files = Object.fromEntries(returnMembers.map((name, i) => {
    const member = members[i] as { name?: unknown; csv?: unknown } | null;
    check(member?.name === name && typeof member.csv === "string" && Buffer.byteLength(member.csv) <= memberByteLimit, "return_packet_mismatch");
    return [name, member.csv];
  })) as ReturnFiles;
  // Checking the canonical bytes rejects extra or duplicate members/fields, inconsistent digests and scope substitutions.
  check(raw === encodeReturnPacket(permit, files), "return_packet_mismatch");
  const summaries = csvRows(files["batches.csv"], summaryHeader);
  control(summaries.length === payouts.length);
  const assessed = payouts.map((p, i) => {
    const matches = summaries.filter((row) => row.batch_id === p.id), row = matches[0];
    control(matches.length === 1 && row.status === p.status &&
      isDeepStrictEqual(values(row, ["statement_minus_expected_try", "bank_minus_statement_try"]), p.cents) &&
      isDeepStrictEqual([row.allocations, row.statement_rows, row.bank_rows], p.observations.map(String)));
    return readEvidence(files[returnMembers[i + 1]], p);
  });
  return { rule, ledgerVersion: returnCut.version, through: returnCut.to, files: returnMembers.length, payouts: assessed.length,
    evidenceRows: assessed.reduce((total, p) => total + p.evidenceRows, 0), bankKurus: assessed.map((p) => p.bank),
    observedBankPayouts: assessed.filter((p) => p.bank !== null).length, pendingBankPayouts: assessed.filter((p) => p.bank === null).length };
}

export function verifyDeliveredReturn(raw: string, permit: ReturnPermit, deliverySeal: string) {
  const receipt = inspectReturnPacket(raw, permit);
  check(sha256(raw) === deliverySeal, "return_packet_mismatch");
  return { ...receipt, independentlyPinned: true, verifiedOffline: true };
}

const baseQuery = () => new URLSearchParams({ version: String(returnCut.version), from: returnCut.from, to: returnCut.to, channel: returnCut.channel });
function exportPath(name: Member) {
  const q = baseQuery();
  q.set("report", name === "batches.csv" ? "batches" : "evidence");
  if (name !== "batches.csv") { q.set("batchChannel", returnCut.channel); q.set("batch", name.slice(0, -4)); }
  return `/api/workspace/ledger/export?${q}`;
}

export async function collectFinancialReturn(app: Pick<PilotApp, "request">, login: Login, permit?: ReturnPermit) {
  check(permit && isDeepStrictEqual(permit, syntheticReturnPermit(login.workspace)), "return_scope_mismatch");
  const files = Object.fromEntries(await Promise.all(returnMembers.map(async (name) => {
    const reply = await app.request(exportPath(name), login);
    requirePilot(reply.status === 200 && reply.headers["cache-control"] === "private, no-store" && reply.headers["x-content-type-options"] === "nosniff" &&
      reply.headers["content-type"]?.startsWith("text/csv") && reply.headers["x-meridian-ledger-version"] === String(returnCut.version) &&
      reply.headers["set-cookie"] === undefined && Buffer.byteLength(reply.text) <= memberByteLimit, "Expected a private, scoped and pinned return file.");
    return [name, reply.text];
  }))) as ReturnFiles;
  const packet = encodeReturnPacket(permit, files);
  inspectReturnPacket(packet, permit);
  return packet;
}

export async function verifyReturnAccess(app: PilotApp, selected: Login, controlLogin: Login) {
  for (const [options, error] of [[undefined, "Özel çalışma alanında oturum açın."],
    [{ workspace: selected.workspace, cookie: controlLogin.cookie }, "Bu sekmenin çalışma alanı değişti. Sayfayı yenileyin."]] as const) {
    const reply = await app.request(exportPath("TY-1114-A.csv"), options);
    requirePilot(reply.status === 401 && reply.headers["cache-control"] === "private, no-store" && reply.headers["content-type"]?.startsWith("application/json") &&
      reply.headers["content-disposition"] === undefined && reply.headers["set-cookie"] === undefined && isDeepStrictEqual(JSON.parse(reply.text), { error }),
    "Anonymous and cross-workspace requests must not receive a return file.");
  }
}
