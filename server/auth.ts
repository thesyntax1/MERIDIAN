import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import type { Database, Query } from "./database";
import type { WorkspaceIdentity } from "../lib/contracts";

export class ServiceError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "ServiceError"; }
}

export type SessionIdentity = { accountId: string; workspace: WorkspaceIdentity };
type IdentityRow = { account_id: string; workspace_id: string; name: string; email: string };
const SESSION_TTL = 60 * 60 * 24;
export const sessionTtlSeconds = SESSION_TTL;
export const hash = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const tokenFormat = /^[a-zA-Z0-9_-]{43}$/;
export const tokenValid = (value?: string): value is string => !!value && tokenFormat.test(value);

export function emailField(input: unknown) {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) || /[^\x21-\x7e]/.test(email)) throw new ServiceError(400, "Geçerli bir e-posta adresi girin.");
  return email;
}
function passwordField(input: unknown, signup: boolean) {
  if (typeof input !== "string" || input.length < (signup ? 12 : 1) || Buffer.byteLength(input, "utf8") > 256) throw new ServiceError(400, signup ? "Parola en az 12 karakter, en fazla 256 bayt olmalı." : "Geçerli bir parola girin.");
  return input;
}
export function workspaceField(input: unknown) {
  const name = typeof input === "string" ? input.trim().normalize("NFC") : "";
  if (name.length < 2 || name.length > 70 || /[\x00-\x1f\x7f]/.test(name)) throw new ServiceError(400, "Çalışma alanı adı 2–70 karakter olmalı.");
  return name;
}

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((res, rej) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 96 * 1024 * 1024 }, (error, key) => error ? rej(error) : res(key)));
}
async function passwordDigest(password: string) {
  const salt = randomBytes(24);
  return `scrypt-v1$${salt.toString("base64url")}$${(await derive(password, salt)).toString("base64url")}`;
}
async function verifyPassword(password: string, stored?: string) {
  const [version, salt, encoded] = stored?.split("$") ?? [];
  const actual = await derive(password, salt ? Buffer.from(salt, "base64url") : Buffer.alloc(24));
  const expected = encoded ? Buffer.from(encoded, "base64url") : Buffer.alloc(64);
  return expected.length === actual.length && timingSafeEqual(actual, expected) && version === "scrypt-v1";
}
const toIdentity = (row: IdentityRow): SessionIdentity => ({ accountId: row.account_id, workspace: { id: row.workspace_id, name: row.name, email: row.email } });

async function createSession(db: Query, accountId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query("INSERT INTO meridian.sessions (digest, account_id, expires_at) VALUES ($1, $2, now() + ($3::integer * interval '1 second'))", [hash(token), accountId, SESSION_TTL]);
  return token;
}

async function limit(db: Query, key: string, maximum: number, seconds: number) {
  const { rows } = await db.query<{ attempts: number }>(`
    INSERT INTO meridian.auth_limits AS current (digest, attempts, expires_at)
    VALUES ($1, 1, now() + ($2::integer * interval '1 second'))
    ON CONFLICT (digest) DO UPDATE SET
      attempts = CASE WHEN current.expires_at <= now() THEN 1 ELSE LEAST(current.attempts + 1, 1000000) END,
      expires_at = CASE WHEN current.expires_at <= now() THEN EXCLUDED.expires_at ELSE current.expires_at END
    RETURNING attempts`, [hash(key), seconds]);
  if (rows[0].attempts > maximum) throw new ServiceError(429, "Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.");
}

export async function registerAccount(db: Database, raw: Record<string, unknown>, oldToken?: string, claim?: (tx: Query) => Promise<void>) {
  const email = emailField(raw.email);
  const name = workspaceField(raw.name);
  const password = passwordField(raw.password, true);
  await limit(db, "signup-global", 40, 3600);
  const accountId = randomUUID(), workspaceId = randomUUID();
  const passwordHash = await passwordDigest(password);
  try {
    return await db.transaction(async (tx) => {
      if (claim) await claim(tx);
      await tx.query("INSERT INTO meridian.workspaces (id, name) VALUES ($1, $2)", [workspaceId, name]);
      await tx.query("INSERT INTO meridian.accounts (id, workspace_id, email, password_hash) VALUES ($1, $2, $3, $4)", [accountId, workspaceId, email, passwordHash]);
      const token = await createSession(tx, accountId);
      await revokeSession(tx, oldToken);
      return { token, identity: { accountId, workspace: { id: workspaceId, name, email } } };
    });
  } catch (error) {
    if ((error as { code?: string })?.code === "23505") throw new ServiceError(409, "Bu e-postayla çalışma alanı oluşturulamadı. Hesabınız varsa oturum açın.");
    throw error;
  }
}

export async function loginAccount(db: Database, raw: Record<string, unknown>, oldToken?: string) {
  const email = emailField(raw.email);
  const password = passwordField(raw.password, false);
  await limit(db, `login:${email}`, 8, 900);
  await limit(db, "login-global", 180, 60);
  const { rows: [row] } = await db.query<IdentityRow & { password_hash: string }>(`
    SELECT a.id AS account_id, a.workspace_id, w.name, a.email, a.password_hash
    FROM meridian.accounts a JOIN meridian.workspaces w ON w.id = a.workspace_id
    WHERE a.email = $1 AND a.access_suspended_at IS NULL`, [email]);
  if (!await verifyPassword(password, row?.password_hash) || !row) throw new ServiceError(401, "E-posta veya parola yanlış.");
  return db.transaction(async (tx) => {
    // Serialize session creation with the operator's suspension after the expensive password check.
    const { rows: [active] } = await tx.query(`SELECT 1 FROM meridian.accounts
      WHERE id = $1 AND access_suspended_at IS NULL FOR UPDATE`, [row.account_id]);
    if (!active) throw new ServiceError(401, "E-posta veya parola yanlış.");
    await tx.query("DELETE FROM meridian.sessions WHERE expires_at <= now()");
    await tx.query("DELETE FROM meridian.auth_limits WHERE expires_at <= now() OR digest = $1", [hash(`login:${email}`)]);
    const token = await createSession(tx, row.account_id);
    await revokeSession(tx, oldToken);
    return { token, identity: toIdentity(row) };
  });
}

export async function readSession(db: Query, token?: string): Promise<SessionIdentity | null> {
  if (!tokenValid(token)) return null;
  const { rows: [row] } = await db.query<IdentityRow>(`
    SELECT a.id AS account_id, a.workspace_id, w.name, a.email
    FROM meridian.sessions s JOIN meridian.accounts a ON a.id = s.account_id
    JOIN meridian.workspaces w ON w.id = a.workspace_id
    WHERE s.digest = $1 AND s.expires_at > now() AND a.access_suspended_at IS NULL`, [hash(token)]);
  return row ? toIdentity(row) : null;
}

export async function revokeSession(db: Query, token?: string) {
  if (tokenValid(token)) await db.query("DELETE FROM meridian.sessions WHERE digest = $1", [hash(token)]);
}
