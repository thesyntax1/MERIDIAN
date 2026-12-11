import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { isDeepStrictEqual } from "node:util";
import type { TaskHistory } from "../lib/command/history";
import type { IntakePreview } from "../lib/close-intake";
import type { CommandDesk, ReviewDetail } from "../lib/command/model";
import { reviewParams } from "../lib/command/statement-lines";
import type { WorkspaceResponse } from "../lib/contracts";
import type { CustomerBoard, CustomerSession } from "../lib/customer";
import { readCsv } from "../lib/csv";
import type { LedgerImportResult } from "../lib/ledger/contracts";
import { ledgerHeaders } from "../lib/ledger/input";
import type { LedgerFile } from "../lib/ledger/model";
import { sampleFiles } from "../lib/ledger/sample";
import type { PilotAccessMode } from "../server/pilot-preflight";
import { expectBlock, PilotFailure, requirePilot } from "./private-pilot-guard";
import { collectFinancialReturn, syntheticReturnPermit, verifyReturnAccess, type ReturnPermit } from "./private-pilot-return";
import type { PilotApp } from "./private-pilot-runtime";

const session = "/api/customer/session", ledger = "/api/customer/ledger", command = "/api/customer/command", workspace = "/api/workspace";
const to = "2024-11-18", short = "recovery:ty:TY-1114-A", balanced = "recovery:ty:TY-1116-B";
// Move the repository's synthetic events to a fixed past cut without changing any amounts, references or intervals.
const sample = sampleFiles.map((f) => ({ ...f, csv: f.csv.replaceAll(",2026-11-", ",2024-11-") }));
const bank = (event: string, amount: string): LedgerFile[] => [{ kind: "transfer", name: "synthetic-bank.csv",
  csv: `${ledgerHeaders.transfer.join(",")}\n${event},${to},Trendyol,TY-1114-A,${amount}\n` }];

type Account = { email: string; password: string; name: string };
type Login = { cookie: string; workspace: string };
const makeAccount = (n: "alpha" | "beta" | "pending" | "suspended"): Account => ({ email: `${n}@meridian-pilot.invalid`, password: randomBytes(24).toString("base64url"), name: `Synthetic Pilot ${n}` });
const same = (actual: unknown, expected: unknown, label: string) => requirePilot(isDeepStrictEqual(actual, expected), `${label} did not match the synthetic control.`);
const scoped = (login: Login, payload?: object) => ({ ...login, payload });

type Options = Parameters<PilotApp["request"]>[1];
async function json<T>(app: PilotApp, path: string, label: string, status = 200, options?: Options) {
  const reply = await app.request(path, options).catch(() => { throw new PilotFailure(`${label}: loopback HTTPS request failed.`); });
  requirePilot(reply.status === status, `${label}: expected HTTP ${status}, got ${reply.status}.`);
  requirePilot(reply.headers["cache-control"] === "private, no-store", `${label}: response must be private and no-store.`);
  requirePilot(reply.headers["content-type"]?.startsWith("application/json"), `${label}: expected a JSON response.`);
  return { body: JSON.parse(reply.text) as T, headers: reply.headers };
}
function sessionCookie(headers: IncomingHttpHeaders) {
  const cookie = headers["set-cookie"]?.find((s) => s.startsWith("meridian_session="));
  requirePilot(cookie && /;\s*Secure(?:;|$)/i.test(cookie) && /;\s*HttpOnly(?:;|$)/i.test(cookie) && /;\s*SameSite=Strict(?:;|$)/i.test(cookie), "Expected a Secure, HttpOnly, Strict session cookie.");
  const field = cookie.split(";")[0];
  requirePilot(/^meridian_session=[A-Za-z0-9_-]{43}$/.test(field), "The session cookie had an unexpected format.");
  return field;
}
async function authenticate(app: PilotApp, a: Account, code?: string): Promise<Login> {
  const payload = { email: a.email, password: a.password, ...(code ? { action: "redeem", code } : { action: "sign-in" }) };
  const { body, headers } = await json<CustomerSession>(app, session, code ? "Redeem invitation" : "Sign in", code ? 201 : 200, { payload });
  requirePilot(body.enabled && body.workspace?.email === a.email && body.workspace.name === a.name, "Sign-in returned the wrong workspace.");
  return { cookie: sessionCookie(headers), workspace: body.workspace.id };
}
async function signOut(app: PilotApp, login: Login) {
  const { body } = await json<CustomerSession>(app, session, "Sign out", 200, scoped(login, { action: "sign-out" }));
  same(body, { enabled: true, workspace: null }, "Signed-out session");
  await json(app, command, "Revoked session", 401, scoped(login));
}
const readBoard = async (app: PilotApp, login: Login, pick = "") => (await json<CustomerBoard>(app, ledger + pick, "Read ledger", 200, scoped(login))).body;
const reviewPath = (key: string, version: number, format?: "brief" | "csv") => {
  const scope = { key, version, to };
  return `${command}?${format ? reviewParams(scope, format) : reviewParams({ ...scope, linePage: 1, proofPage: 1 })}`;
};
const readReview = async (app: PilotApp, login: Login, key: string, version: number) =>
  (await json<{ review: ReviewDetail }>(app, reviewPath(key, version), "Read pinned payout", 200, scoped(login))).body.review;
const readCsvExport = async (app: PilotApp, login: Login, key: string, version: number) =>
  (await json<{ csv: string }>(app, reviewPath(key, version, "csv"), "Export pinned statement lines", 200, scoped(login))).body.csv;
const subjectExport = `${workspace}/ledger/export?${new URLSearchParams({ report: "evidence", version: "1", from: to, to,
  channel: "Trendyol", batchChannel: "Trendyol", batch: "TY-1114-A" })}`;
async function returnEvidenceCsv(app: PilotApp, login: Login) {
  const reply = await app.request(subjectExport, scoped(login));
  requirePilot(reply.status === 200 && reply.headers["cache-control"] === "private, no-store" &&
    reply.headers["content-type"]?.startsWith("text/csv") && reply.headers["x-meridian-ledger-version"] === "1",
  "The selected account must receive a private, pinned evidence CSV before suspension.");
  const [header, ...rows] = readCsv(reply.text);
  const records = rows.filter((row) => row[header.indexOf("level")] === "batch_record");
  same(records.map((row) => [row[header.indexOf("event_id")], row[header.indexOf("record_amount_try")]]),
    [["PILOT-SUSPENDED-EVIDENCE", "2.50"]], "Returned synthetic evidence records");
  return reply.text;
}

async function preview(app: PilotApp, login: Login, files: LedgerFile[], expected: [number, number, number], payout?: IntakePreview["payout"]) {
  const draft = { action: "preview", consent: true, currency: "TRY", files };
  const { body } = await json<{ preview: IntakePreview }>(app, ledger, "Validate synthetic upload", 200, scoped(login, draft));
  const { digest, baseVersion, added, duplicates } = body.preview;
  same([baseVersion, added, duplicates], expected, "Import preview counts");
  if (payout !== undefined) same(body.preview.payout, payout, "Payout direction after approval");
  requirePilot(/^[a-f0-9]{64}$/.test(digest), "No valid digest was returned for the reviewed files.");
  return { ...draft, action: "commit", digest, baseVersion, approve: true };
}
async function commit(app: PilotApp, login: Login, payload: object, status: 200 | 201, version: number, rows: number) {
  const { body } = await json<{ saved: LedgerImportResult }>(app, ledger, "Apply reviewed import", status, scoped(login, payload));
  same([body.saved.version, body.saved.receipt?.count ?? null], [version, status === 201 ? rows : null], "Committed version and receipt");
  if (status === 200) same(body.saved.duplicates, rows, "Duplicate replay count");
}

async function capture(app: PilotApp, a: Login, b: Login) {
  await json(app, reviewPath(short, 1, "csv"), "Wrong workspace precondition", 401, { cookie: b.cookie, workspace: a.workspace });
  const [original, latest, pair, aCsv, bView, bCsv, board, history] = await Promise.all([
    readReview(app, a, short, 1), readReview(app, a, short, 2), readReview(app, a, balanced, 1), readCsvExport(app, a, balanced, 1),
    readReview(app, b, short, 1), readCsvExport(app, b, short, 1), readBoard(app, a, "?days=14&channel=Trendyol&version=1"),
    json<{ history: TaskHistory }>(app, `${command}?${new URLSearchParams({ history: short, through: "1" })}`, "Read pinned decision", 200, scoped(a)).then((r) => r.body.history),
  ]);
  const [header, ...rows] = readCsv(aCsv);
  const column = (key: string) => header.indexOf(key);
  same(rows.filter((r) => r[column("section")] === "line").length, 5, "Full source CSV row count");
  same(rows.find((r) => r[column("metric")] === "offsetting_amount")?.[column("value")], "2.00", "Exported offset amount");
  requirePilot(!bCsv.includes("TY-61001") && !bCsv.includes(",line,"), "Another workspace's source rows appeared in the export.");
  same([bView.item.expected, bView.item.posted, bView.item.bank, bView.item.bankDelta], [null, null, 2555, null], "Same-reference workspace isolation");
  same([board.scope.version, board.head, board.eventsAtVersion, board.totals.net, board.totals.result, board.totals.bank], [1, 2, 64, 185910, 89900, 125235], "Pinned ledger control totals");
  same([original.item.platformDelta, original.item.bankDelta, latest.item.platformDelta, latest.item.bankDelta], [-1690, -400, -1690, 0], "Independent payout stages before and after v2");
  same([pair.statement.lower, pair.statement.higher, pair.statement.net, pair.statement.offset, pair.item.bankDelta], [-200, 200, 0, 200, 0], "Offsetting statement lines");
  same([history.recordedStatus, history.decisions.items[0]?.revision], ["done", 1], "Saved follow-up");
  return { original, latest, pair, aCsv, bView, bCsv, board, history };
}

async function verifyIntakeStopped(app: PilotApp, login: Login, approved: Awaited<ReturnType<typeof preview>>) {
  const paused = await json<CustomerSession>(app, session, "Closed mode with the existing session", 200, scoped(login));
  same(paused.body, { enabled: false, workspace: null }, "Closed session response");
  requirePilot(paused.headers["set-cookie"] === undefined, "Closed session response must not set a cookie.");
  const { files, currency, consent } = approved;
  for (const [path, label, payload] of [
    [ledger, "Closed ledger read", undefined],
    [reviewPath(short, 1, "csv"), "Closed pinned CSV", undefined],
    ["/api/customer/cash-runway", "Closed cash runway", undefined],
    [ledger, "Closed upload preview", { action: "preview", files, currency, consent }],
    [ledger, "Closed approved import", approved],
  ] as const) {
    const denied = await json(app, path, label, 503, scoped(login, payload));
    same(denied.body, { error: "Private customer access is off on this deployment. Use the synthetic demo instead." }, label);
    requirePilot(denied.headers["set-cookie"] === undefined, `${label}: the denial must not set a cookie.`);
  }
}

type Suspension = {
  account: Account; logins: [Login, Login]; approved: Awaited<ReturnType<typeof preview>>;
  before: Awaited<ReturnType<PilotApp["readSyntheticAccessWitness"]>>;
};
async function verifySubjectDenied(app: PilotApp, { account: { email, password }, logins, approved }: Suspension) {
  const noCookie = (headers: IncomingHttpHeaders) => requirePilot(headers["set-cookie"] === undefined, "Denied access must not create a session.");
  const deniedBody = { error: "Your session or workspace changed. Sign in again before retrying." };
  for (const login of logins) {
    const ledgerView = await json(app, ledger, "Denied ledger session", 401, scoped(login));
    same(ledgerView.body, deniedBody, "Denied ledger response");
    noCookie(ledgerView.headers);
    const sessionView = await json(app, session, "Read denied session", 200, scoped(login));
    same(sessionView.body, { enabled: true, workspace: null }, "Denied session response");
    noCookie(sessionView.headers);
    const legacy = await json(app, workspace, "Read denied legacy workspace", 200, scoped(login));
    same(legacy.body, { snapshot: null, signupAllowed: false }, "Denied legacy workspace response");
    noCookie(legacy.headers);
  }
  for (const [path, payload] of [
    [reviewPath(short, 1, "csv"), undefined], ["/api/customer/cash-runway", undefined], [ledger, approved],
  ] as const) {
    const denied = await json(app, path, "A stale cookie cannot read or apply a reviewed import", 401, scoped(logins[0], payload));
    same(denied.body, deniedBody, "Denied private request response");
    noCookie(denied.headers);
  }
  for (const [path, action, error] of [[session, "sign-in", "We couldn't sign you in with those details."],
    [workspace, "login", "E-posta veya parola yanlış."]] as const) {
    const denied = await json(app, path, "The subject cannot sign back in", 401, { payload: { action, email, password } });
    same(denied.body, { error }, "Generic sign-in denial");
    noCookie(denied.headers);
  }
}

async function verifySuspension(app: PilotApp, subject: Suspension) {
  await verifySubjectDenied(app, subject);
  same(await app.readSyntheticAccessWitness(subject.logins[0].workspace), { ...subject.before, suspended: true, sessions: 0 },
    "The suspended account and ledger stay intact; no old grant or new import was saved");
}

async function prepareSuspension(app: PilotApp): Promise<Suspension> {
  const account = makeAccount("suspended"), { email, name, password } = account;
  const first = await authenticate(app, account, await app.invite(email, name));
  const { body, headers } = await json<WorkspaceResponse>(app, workspace, "Legacy sign-in before suspension", 200,
    { payload: { action: "login", email, password } });
  requirePilot(body.snapshot?.workspace.id === first.workspace, "Both sessions must belong to the selected workspace.");
  const logins: [Login, Login] = [first, { workspace: body.snapshot.workspace.id, cookie: sessionCookie(headers) }];
  requirePilot(logins[0].cookie !== logins[1].cookie, "The suspension needs two separate, working sessions.");
  await commit(app, first, await preview(app, first, bank("PILOT-SUSPENDED-EVIDENCE", "2.50"), [0, 1, 0]), 201, 1, 1);
  same((await readReview(app, logins[1], short, 1)).item.bank, 250, "Pinned evidence before suspension");
  await readCsvExport(app, logins[1], short, 1);
  const approved = await preview(app, first, bank("PILOT-SUSPENDED-IMPORT", "1.00"), [1, 1, 0]);
  const before = await app.readSyntheticAccessWitness(first.workspace);
  same([before.suspended, before.sessions, before.ledgerHead, before.ledgerEvents], [false, 2, 1, 1], "Suspension starting state");
  requirePilot(/^[a-f0-9]{64}$/.test(before.evidenceSha256), "Missing the synthetic account's financial witness.");
  return { account, logins, approved, before };
}

type SourceControls = {
  restart: (mode: PilotAccessMode, afterSuspension?: boolean) => Promise<PilotApp>;
  backupBeforeSuspension: (returnedCsv: string) => Promise<void>;
  keepFinancialReturn: (permit: ReturnPermit, packet: string) => Promise<void>;
};
export async function exerciseSource(app: PilotApp, { restart, backupBeforeSuspension, keepFinancialReturn }: SourceControls) {
  same((await json<CustomerSession>(app, session, "Private gate")).body, { enabled: true, workspace: null }, "Anonymous session");
  requirePilot((await app.request("/workspace/command")).status === 200, "The private decision desk page did not render.");
  await json(app, ledger, "Anonymous ledger", 401);
  await json(app, reviewPath(short, 1, "csv"), "Anonymous CSV", 401);
  await json(app, workspace, "Public registration disabled", 403, { payload: { action: "register" } });
  await json(app, session, "Wrong request origin", 403, { origin: "https://unrelated.invalid", payload: { action: "sign-out" } });
  const alpha = makeAccount("alpha"), beta = makeAccount("beta");
  const invite = await app.invite(alpha.email, alpha.name), first = await authenticate(app, alpha, invite);
  await json(app, session, "Invitation cannot be reused", 403, { payload: { action: "redeem", email: alpha.email, password: alpha.password, code: invite } });
  await signOut(app, first);
  const a = await authenticate(app, alpha), b = await authenticate(app, beta, await app.invite(beta.email, beta.name));
  requirePilot(a.workspace !== b.workspace, "The two invitations did not create separate workspaces.");
  same((await readBoard(app, a)).head, 0, "Empty ledger");

  const statement = sample.find(({ kind }) => kind === "statement")!;
  const badAmount = { ...statement, csv: statement.csv.replace("R-01,-152.25", 'R-01,"bad-decimal-sentinel"') };
  const { body: issue } = await json<{ code: string; error: string; location: object }>(app, ledger, "Mark the faulty statement field", 422,
    scoped(a, { action: "preview", consent: true, currency: "TRY", files: [badAmount] }));
  same([issue.code, issue.location], ["row", { file: statement.name, row: 4, field: "amount" }], "CSV field diagnostic");
  requirePilot(!issue.error.includes("bad-decimal-sentinel"), "A raw record value appeared in the validation error.");
  const draft = await preview(app, a, sample, [0, 64, 0], { key: short, version: 1, to, id: "TY-1114-A", channel: "Trendyol", status: "platform_gap" });
  same((await readBoard(app, a)).head, 0, "Validation did not write to the ledger");
  await json(app, ledger, "Import requires explicit approval", 400, scoped(a, { ...draft, approve: false }));
  await commit(app, a, draft, 201, 1, 64);
  await commit(app, a, draft, 200, 1, 64);
  await preview(app, a, sample, [1, 0, 64], null);
  await json(app, reviewPath(short, 1, "csv"), "Unrelated tenant export", 404, scoped(b));

  const { body: { desk } } = await json<{ desk: CommandDesk }>(app, command, "Read follow-ups", 200, scoped(a));
  const task = desk.tasks.items.find((item) => item.task.key === short);
  requirePilot(task && task.revision === 0, "Missing initial payout review task.");
  await json(app, command, "Record review outcome", 201, scoped(a, { action: "task", key: short, revision: 0, fingerprint: task.fingerprint,
    status: "done", until: null, note: "Synthetic rehearsal: checked the statement and bank records.", requestId: randomUUID() }));
  await commit(app, a, await preview(app, a, bank("PILOT-LATE-BANK", "4.00"), [1, 1, 0]), 201, 2, 1);
  await commit(app, b, await preview(app, b, bank("PILOT-BETA-BANK", "25.55"), [0, 1, 0]), 201, 1, 1);
  const before = await capture(app, a, b);
  // A new, valid row at the current head would create v3 if the closed deployment applied it.
  const approved = await preview(app, a, bank("PILOT-STOP-CHECK", "0.01"), [2, 1, 0]);
  await verifyIntakeStopped(await restart("closed"), a, approved);
  const reopened = await restart("invite-only");
  same(await capture(reopened, a, b), before, "Unchanged ledger and pinned evidence after the closed-mode requests");
  const permit = syntheticReturnPermit(a.workspace);
  const noRequest = { request: async () => { throw new PilotFailure("A rejected return selection must not make an HTTP request."); } };
  await expectBlock(() => collectFinancialReturn(noRequest, a), "return_scope_mismatch");
  await expectBlock(() => collectFinancialReturn(noRequest, b, permit), "return_scope_mismatch");
  await expectBlock(() => collectFinancialReturn(noRequest, a, { ...permit, cut: { ...permit.cut, version: 2 } }), "return_scope_mismatch");
  await verifyReturnAccess(reopened, a, b);
  await keepFinancialReturn(permit, await collectFinancialReturn(reopened, a, permit));
  const suspended = await prepareSuspension(reopened);
  // These grants remain usable across both archive cuts. Recovery cannot pass by revoking them at the source.
  const activeAtBackup = await authenticate(reopened, alpha), invited = makeAccount("pending");
  const unredeemedInvite = { account: invited, code: await reopened.invite(invited.email, invited.name) };
  same(await readCsvExport(reopened, activeAtBackup, balanced, 1), before.aCsv, "Live session at the older archive cut");
  await backupBeforeSuspension(await returnEvidenceCsv(reopened, suspended.logins[0]));
  const decision = await reopened.suspendSyntheticAccount(suspended.logins[0].workspace, b.workspace);
  await verifySuspension(reopened, suspended);
  same(await capture(reopened, a, b), before, "Other workspaces keep their sessions and pinned evidence after suspension");
  const restarted = await restart("invite-only", true);
  await verifySuspension(restarted, suspended);
  same(await capture(restarted, a, b), before, "Unrelated workspaces after restarting the suspended state");
  await signOut(restarted, a); await signOut(restarted, b);
  same(await readCsvExport(restarted, activeAtBackup, balanced, 1), before.aCsv, "Live session at the newer archive cut");
  return { accounts: [alpha, beta] as const, suspended, decision, originalSessions: [a, b] as const, activeAtBackup, unredeemedInvite, before };
}

type Scenario = Awaited<ReturnType<typeof exerciseSource>>;
async function verifyOldGrantsDenied(app: PilotApp, source: Scenario) {
  for (const login of source.originalSessions) await json(app, command, "Original source session is refused after recovery", 401, scoped(login));
  await json(app, reviewPath(balanced, 1, "csv"), "Pre-backup live cookie is rejected after recovery", 401, scoped(source.activeAtBackup));
  const { account: { email, password }, code } = source.unredeemedInvite;
  const invitation = await json(app, session, "Pre-backup unused invitation is rejected after recovery", 403,
    { payload: { action: "redeem", email, password, code } });
  same(invitation.body, { error: "This invitation is not available for that email. Check the code or ask your Meridian contact for a new invitation." }, "Restored invitation denial");
  requirePilot(invitation.headers["set-cookie"] === undefined, "The old invitation must not create a session after recovery.");
}
async function restoredControls(app: PilotApp, source: Scenario) {
  const [a, b] = await Promise.all(source.accounts.map((account) => authenticate(app, account)));
  same([a.workspace, b.workspace], source.originalSessions.map((login) => login.workspace), "Restored workspace identities");
  return [a, b] as const;
}

export async function verifyRestore(app: PilotApp, source: Scenario) {
  await verifyOldGrantsDenied(app, source);
  await verifySuspension(app, source.suspended);
  const [a, b] = await restoredControls(app, source);
  const after = await capture(app, a, b);
  same(after, source.before, "Restored pinned reviews, statement CSVs, decision history and ledger receipt");
  // The lifecycle check reuses these two control sessions, rather than triggering login maintenance after removal.
  return { controlSessions: [a, b] as const, evidence: { through: to, receiptEvents: after.board.eventsAtVersion,
    ledgerVersion: after.board.scope.version, latestVersion: after.board.head,
    initialGapsKurus: { statement: after.original.item.platformDelta, bank: after.original.item.bankDelta },
    offsetKurus: after.pair.statement.offset, statementCsvSha256: createHash("sha256").update(after.aCsv).digest("hex") } };
}

export async function verifyAfterRemoval(app: PilotApp, source: Scenario, [a, b]: readonly [Login, Login]) {
  const stale = await app.request(subjectExport, scoped(source.suspended.logins[0]));
  requirePilot(stale.status === 401 && stale.headers["cache-control"] === "private, no-store" && stale.headers["set-cookie"] === undefined,
    "The removed workspace must not serve a fresh copy of its evidence to the stale session.");
  same(await capture(app, a, b), source.before, "Both controls keep their sessions, pinned reports and exact CSVs after removal");
}

export async function verifyRemovalRestore(app: PilotApp, source: Scenario) {
  await verifyOldGrantsDenied(app, source);
  await verifyAfterRemoval(app, source, await restoredControls(app, source));
  // No valid grant can be used to read or write, and the former synthetic password is no longer accepted on either surface.
  // These new sign-in attempts may create a fresh email-scoped auth limiter, not a session or restored content.
  await verifySubjectDenied(app, source.suspended);
}
