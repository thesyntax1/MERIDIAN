import type { NextRequest } from "next/server";
import { exportCaseJournal } from "@/server/cases";
import { handleError, privateHeaders, scopedWorkspace } from "@/server/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const text = await exportCaseJournal(db, identity, request.nextUrl.searchParams.get("case") ?? "");
    return new Response(text, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="meridian-inceleme-gecmisi.csv"' } });
  } catch (error) { return handleError(error); }
}
