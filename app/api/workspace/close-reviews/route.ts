import type { NextRequest } from "next/server";
import { ReviewError } from "@/lib/reviews/model";
import { readReviews, writeReview } from "@/server/close-reviews";
import { assertSameOrigin, handleError, json, privateHeaders, requestJson, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (e: unknown) => e instanceof ReviewError ? json({ error: e.message }, e.status) : handleError(e);
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const result = await readReviews(db, identity, request.nextUrl.searchParams);
    return result.kind === "csv" ? new Response(result.csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${result.filename}"` } }) : json(result);
  } catch (e) { return failure(e); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    if (request.nextUrl.searchParams.size) throw new ReviewError(400, "Hareket kaydında URL filtresi kullanılamaz.");
    const result = await writeReview(db, identity, await requestJson(request, 8_192));
    return json(result, result.replay ? 200 : 201);
  } catch (e) { return failure(e); }
}
