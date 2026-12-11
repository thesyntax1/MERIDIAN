import { randomBytes } from "node:crypto";
import { emailField, hash, registerAccount, tokenValid, workspaceField } from "./auth";
import { CustomerError } from "./customer-policy";
import type { Database, Query } from "./database";

const hours = 48;
const notValid = () => new CustomerError(403, "This invitation is not available for that email. Check the code or ask your Meridian contact for a new invitation.");

export async function issueCustomerInvite(db: Database, input: { email: string; name: string }) {
  const email = emailField(input.email), name = workspaceField(input.name);
  const code = randomBytes(32).toString("base64url");
  const expiresAt = await db.transaction(async (tx) => {
    const found = await tx.query("SELECT 1 FROM meridian.accounts WHERE email = $1", [email]);
    if (found.rows.length) throw new CustomerError(409, "This email already has an account. Invite codes do not grant access to another workspace.");
    await revokeCustomerInvites(tx, email);
    const { rows: [row] } = await tx.query<{ expires_at: string | Date }>(`INSERT INTO meridian.customer_invites (digest, email, workspace_name, expires_at)
      VALUES ($1, $2, $3, now() + ($4::integer * interval '1 hour')) RETURNING expires_at`, [hash(code), email, name, hours]);
    return new Date(row.expires_at).toISOString();
  });
  return { code, expiresAt };
}

export async function revokeCustomerInvites(db: Query, rawEmail: string) {
  const email = emailField(rawEmail);
  const result = await db.query("UPDATE meridian.customer_invites SET revoked_at = now() WHERE email = $1 AND revoked_at IS NULL AND used_at IS NULL RETURNING digest", [email]);
  return result.rows.length;
}

export async function redeemCustomerInvite(db: Database, body: Record<string, unknown>, oldToken?: string) {
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!tokenValid(code)) throw notValid();
  const email = emailField(body.email), digest = hash(code);
  const args = [digest, email];
  const predicate = "digest = $1 AND email = $2 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()";
  // Cheap gate before password derivation. The write is claimed again inside the account transaction.
  const { rows: [invitation] } = await db.query<{ workspace_name: string }>(`SELECT workspace_name FROM meridian.customer_invites WHERE ${predicate}`, args);
  if (!invitation) throw notValid();
  return registerAccount(db, { email, password: body.password, name: invitation.workspace_name }, oldToken, async (tx) => {
    const { rows } = await tx.query(`UPDATE meridian.customer_invites SET used_at = now() WHERE ${predicate} RETURNING digest`, args);
    if (!rows.length) throw notValid();
  });
}
