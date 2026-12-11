import type { NextRequest } from "next/server";
import { exportMime } from "@/lib/meetings/export";
import { ReviewError } from "@/lib/reviews/model";
import { readMeetings, writeMeeting } from "@/server/review-meetings";
import { assertSameOrigin, handleError, json, privateHeaders, requestJson, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (e: unknown) => e instanceof ReviewError ? json({ error: e.message }, e.status) : handleError(e);
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request), result = await readMeetings(db, identity, request.nextUrl.searchParams);
    return result.kind !== "meeting-export" ? json(result) : new Response(result.text, { headers: { ...privateHeaders, "Content-Type": exportMime[result.format],
      "Content-Disposition": `attachment; filename="${result.filename}"` } });
  } catch (e) { return failure(e); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    if (request.nextUrl.searchParams.size) throw new ReviewError(400, "Hareket kaydında URL filtresi kullanılamaz.");
    const result = await writeMeeting(db, identity, await requestJson(request, 9_216));
    return json(result, result.replay ? 200 : 201);
  } catch (e) { return failure(e); }
}
