import type { NextRequest } from "next/server";
import type { CustomerSession } from "@/lib/customer";
import { loginAccount, readSession, revokeSession, tokenValid } from "@/server/auth";
import { customerFailure } from "@/server/customer-http";
import { redeemCustomerInvite } from "@/server/customer-invites";
import { assertCustomerEnabled, CustomerError, customerEnabled } from "@/server/customer-policy";
import { getDatabase } from "@/server/database";
import { assertSameOrigin, json, requestJson, requestToken, writeSessionCookie } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const enabled = customerEnabled(), token = requestToken(request);
    const identity = enabled && tokenValid(token) ? await readSession(await getDatabase(), token) : null;
    return json<CustomerSession>({ enabled, workspace: identity?.workspace ?? null });
  } catch (error) { return customerFailure(error, "auth"); }
}
export async function POST(request: NextRequest) {
  try {
    assertCustomerEnabled(); assertSameOrigin(request);
    const raw = await requestJson(request, 4096), old = requestToken(request);
    const action = raw.action;
    if (action !== "sign-in" && action !== "redeem" && action !== "sign-out") throw new CustomerError(400, "Choose an account action.");
    const db = await getDatabase();
    if (action === "sign-out") {
      await revokeSession(db, old);
      return writeSessionCookie(json<CustomerSession>({ enabled: true, workspace: null }), request);
    }
    const session = action === "redeem" ? await redeemCustomerInvite(db, raw, old) : await loginAccount(db, raw, old);
    return writeSessionCookie(json<CustomerSession>({ enabled: true, workspace: session.identity.workspace }, action === "redeem" ? 201 : 200), request, session.token);
  } catch (error) { return customerFailure(error, "auth"); }
}
