import type { NextRequest } from "next/server";
import { ReviewError } from "@/lib/reviews/model";
import { handleError, json, privateHeaders, scopedWorkspace } from "@/server/http";
import { readReviewRadar } from "@/server/review-radar";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const result = await readReviewRadar(db, identity, request.nextUrl.searchParams);
    if (result.kind === "radar") return json(result);
    return new Response(result.text, { headers: { ...privateHeaders,
      "Content-Type": result.format === "ics" ? "text/calendar; charset=utf-8" : "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${result.filename}"` } });
  } catch (error) {
    return error instanceof ReviewError ? json({ error: error.message }, error.status) : handleError(error);
  }
}
