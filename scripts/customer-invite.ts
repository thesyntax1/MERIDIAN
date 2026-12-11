import { issueCustomerInvite, revokeCustomerInvites } from "../server/customer-invites";
import { assertCustomerEnabled } from "../server/customer-policy";
import { postgresDatabase } from "../server/database";

async function main() {
  const [action, email, name, ...rest] = process.argv.slice(2);
  if (!email || rest.length || !(action === "issue" && name || action === "revoke" && !name)) throw new Error('Usage: npm run customer:invite -- issue <email> "Workspace name" | revoke <email>');
  assertCustomerEnabled();
  const db = await postgresDatabase(process.env.DATABASE_URL!);
  try {
    if (action === "revoke") { console.log(`Revoked ${await revokeCustomerInvites(db, email)} unredeemed invitation(s).`); return; }
    const invite = await issueCustomerInvite(db, { email, name });
    // One-time secret for the authorized addressee only. Do not send to logs, Git or chat.
    console.log(`Private invitation code: ${invite.code}\nExpires (UTC): ${invite.expiresAt}\nUse at ${process.env.MERIDIAN_ORIGIN}/workspace. Transfer securely to the intended recipient.`);
  } finally { await db.close(); }
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : "Could not manage invitation."); process.exitCode = 1; });
