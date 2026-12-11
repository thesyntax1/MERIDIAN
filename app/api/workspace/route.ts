import type { NextRequest } from "next/server";
import type { WorkspaceResponse } from "@/lib/contracts";
import { loginAccount, readSession, registerAccount, revokeSession, ServiceError, tokenValid } from "@/server/auth";
import { backendAvailable, getDatabase, signupAllowed } from "@/server/database";
import { assertSameOrigin, handleError, json, requestJson, requestToken, writeSessionCookie } from "@/server/http";
import { workspaceSnapshot } from "@/server/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const token = requestToken(request);
    if (!tokenValid(token) || !backendAvailable()) return json<WorkspaceResponse>({ snapshot: null, signupAllowed: signupAllowed() });
    const db = await getDatabase();
    const identity = await readSession(db, token);
    return json<WorkspaceResponse>({ snapshot: identity ? await workspaceSnapshot(db, identity) : null, signupAllowed: signupAllowed() });
  } catch (error) { return handleError(error); }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const raw = await requestJson(request, 4096);
    if (!backendAvailable()) throw new ServiceError(503, "Bu dağıtımda çalışma alanı veritabanı yapılandırılmamış.");
    const token = requestToken(request);
    if (raw.action === "logout") {
      if (tokenValid(token)) await revokeSession(await getDatabase(), token);
      return writeSessionCookie(json<WorkspaceResponse>({ snapshot: null, signupAllowed: signupAllowed() }), request);
    }
    if (raw.action !== "register" && raw.action !== "login") throw new ServiceError(400, "Geçerli bir hesap işlemi seçin.");
    if (raw.action === "register" && !signupAllowed()) throw new ServiceError(403, "Bu dağıtımda yeni hesap kaydı kapalı.");
    const db = await getDatabase();
    const session = raw.action === "register" ? await registerAccount(db, raw, token) : await loginAccount(db, raw, token);
    const snapshot = await workspaceSnapshot(db, session.identity);
    return writeSessionCookie(json<WorkspaceResponse>({ snapshot, signupAllowed: signupAllowed() }, raw.action === "register" ? 201 : 200), request, session.token);
  } catch (error) { return handleError(error); }
}
