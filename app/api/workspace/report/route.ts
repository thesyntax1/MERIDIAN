import type { NextRequest } from "next/server";
import { authorized, handleError, privateHeaders } from "@/server/http";
import { exportWorkspaceReport } from "@/server/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await authorized(request);
    const result = await exportWorkspaceReport(db, identity, request.nextUrl.searchParams);
    return new Response(result.text, { headers: {
      ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${result.name}"`, "X-Meridian-Revision": result.revision,
    } });
  } catch (error) { return handleError(error); }
}
