import type { NextRequest } from "next/server";
import { planCsv } from "@/lib/replenishment/export";
import { handleError, privateHeaders, scopedWorkspace } from "@/server/http";
import { readStockPlan } from "@/server/stock-plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const saved = await readStockPlan(db, identity, request.nextUrl.searchParams.get("plan") ?? "");
    return new Response(planCsv(saved), { headers: { ...privateHeaders,
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="meridian-stok-${saved.report.asOf}.csv"`, "X-Meridian-Stock-Plan": saved.receipt.id,
    } });
  } catch (error) { return handleError(error); }
}
