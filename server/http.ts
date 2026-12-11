import { NextResponse, type NextRequest } from "next/server";
import { readSession, ServiceError, sessionTtlSeconds, tokenValid } from "./auth";
import { backendAvailable, getDatabase } from "./database";

export const sessionCookieName = "meridian_session";
export const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

export function json<T>(data: T, status = 200) {
  return NextResponse.json(data, { status, headers: privateHeaders });
}
export function handleError(error: unknown) {
  if (error instanceof ServiceError) return json({ error: error.message }, error.status);
  const detail = error instanceof Error ? error.name : typeof error;
  console.error(`MERIDIAN: workspace operation failed (${detail})`);
  return json({ error: "İşlem şu anda tamamlanamadı. Lütfen tekrar deneyin." }, 500);
}

function originOf(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? url : null;
  } catch { return null; }
}
const loopback = (hostname: string) => ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
const isPreview = (caller: URL | null) => process.env.MERIDIAN_PREVIEW_SITE === "1" && caller?.protocol === "https:" && caller.hostname.endsWith(".e2b.app");

export function assertSameOrigin(request: NextRequest) {
  const raw = request.headers.get("origin");
  const caller = originOf(raw);
  const fetchSite = request.headers.get("sec-fetch-site");
  const target = new URL(request.url);
  const configured = originOf(process.env.MERIDIAN_ORIGIN);
  if (!caller || caller.origin !== raw || (fetchSite && fetchSite !== "same-origin")) throw new ServiceError(403, "İstek bu çalışma alanının adresinden gelmiyor.");
  const direct = caller.origin === target.origin && (caller.protocol === "https:" || loopback(caller.hostname) || process.env.NODE_ENV === "development");
  const hostMatch = caller.host === request.headers.get("host") && (caller.protocol === "https:" || loopback(caller.hostname));
  if (configured ? caller.origin === configured.origin : direct || hostMatch || (isPreview(caller) && fetchSite === "same-origin")) return;
  throw new ServiceError(403, "İstek bu çalışma alanının adresinden gelmiyor.");
}

export async function requestJson(request: NextRequest, maxBytes: number): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new ServiceError(415, "İstek JSON biçiminde olmalı.");
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > maxBytes) throw new ServiceError(413, "İstek boyutu izin verilen sınırı aşıyor.");
  if (!request.body) throw new ServiceError(400, "İstek içeriği bulunamadı.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let count = 0, text = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      count += chunk.value.byteLength;
      if (count > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ServiceError(413, "İstek boyutu izin verilen sınırı aşıyor.");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid JSON shape");
    return data;
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(400, "JSON içeriği okunamadı.");
  } finally { reader.releaseLock(); }
}

export const requestToken = (request: NextRequest) => request.cookies.get(sessionCookieName)?.value;
export function writeSessionCookie(response: NextResponse, request: NextRequest, token?: string) {
  const caller = originOf(request.headers.get("origin")) ?? new URL(request.url);
  const preview = !!isPreview(caller);
  response.cookies.set(sessionCookieName, token ?? "", {
    secure: !loopback(caller.hostname) || caller.protocol === "https:", httpOnly: true,
    path: "/", sameSite: preview ? "none" : "strict", partitioned: preview,
    maxAge: token ? sessionTtlSeconds : 0,
  });
  return response;
}

export async function authorized(request: NextRequest) {
  const token = requestToken(request);
  if (!tokenValid(token) || !backendAvailable()) throw new ServiceError(401, "Özel çalışma alanında oturum açın.");
  const db = await getDatabase();
  const identity = await readSession(db, token);
  if (!identity) throw new ServiceError(401, "Oturum süresi dolmuş. Yeniden oturum açın.");
  return { db, identity };
}

/** A stale-tab precondition, never the source of tenant identity. */
export async function scopedWorkspace(request: NextRequest) {
  const session = await authorized(request);
  if (request.headers.get("x-meridian-workspace") !== session.identity.workspace.id) throw new ServiceError(401, "Bu sekmenin çalışma alanı değişti. Sayfayı yenileyin.");
  return session;
}
