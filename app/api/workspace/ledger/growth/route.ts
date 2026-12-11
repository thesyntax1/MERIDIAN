import type { NextRequest } from "next/server";
import { CostPlanError } from "@/lib/growth/cost-plan";
import { OrderReadError } from "@/lib/ledger/orders";
import { json, privateHeaders, assertSameOrigin, requestJson } from "@/server/http";
import { costCommand, readGrowth } from "@/server/ledger/growth";
import { ledgerFailure, ledgerSession } from "@/server/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
function failure(error: unknown) {
  if (error instanceof OrderReadError || error instanceof CostPlanError) return json({ error: error.message }, error.status);
  return ledgerFailure(error);
}
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    const r = await readGrowth(db, identity, request.nextUrl.searchParams);
    if (r.format === "json") return json(r.view);
    return new Response(r.csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${r.filename}"` } });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await ledgerSession(request);
    const input = await requestJson(request, 12_000);
    const result = await costCommand(db, identity, input);
    return json(result, result.action === "commit" ? 201 : 200);
  } catch (error) { return failure(error); }
}
