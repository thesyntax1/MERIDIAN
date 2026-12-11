import { maxPlanBodyBytes } from "@/lib/replenishment/model";
import type { NextRequest } from "next/server";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "@/server/http";
import { ServiceError } from "@/server/auth";
import { planningView, previewStockPlan, saveStockPlan } from "@/server/stock-plans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    return json(await planningView(db, identity, request.nextUrl.searchParams.get("plan")));
  } catch (error) { return handleError(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const body = await requestJson(request, maxPlanBodyBytes);
    if (body.action === "preview") return json(await previewStockPlan(db, identity, body));
    if (body.action === "save") {
      const result = await saveStockPlan(db, identity, body);
      return json(result, result.duplicate ? 200 : 201);
    }
    throw new ServiceError(400, "Geçerli bir plan işlemi seçin.");
  } catch (error) { return handleError(error); }
}
