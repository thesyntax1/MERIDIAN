import type { NextRequest } from "next/server";
import { ReviewError } from "@/lib/reviews/model";
import { handleError, json, privateHeaders, scopedWorkspace } from "@/server/http";
import { readReviewPacket } from "@/server/review-packet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const result = await readReviewPacket(db, identity, request.nextUrl.searchParams);
    if (result.kind === "packet") return json(result);
    return new Response(result.bytes, { headers: { ...privateHeaders, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${result.filename}"` } });
  } catch (error) {
    return error instanceof ReviewError ? json({ error: error.message }, error.status) : handleError(error);
  }
}
