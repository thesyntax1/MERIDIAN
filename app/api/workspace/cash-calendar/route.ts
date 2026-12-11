import type { NextRequest } from "next/server";
import { maxCalendarBodyBytes } from "@/lib/cash/model";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "@/server/http";
import { ServiceError } from "@/server/auth";
import { cashView, previewCash, saveCash, setCashFocus } from "@/server/cash";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const q = request.nextUrl.searchParams;
    return json(await cashView(db, identity, q.get("scenario"), q.get("purchase")));
  } catch (error) { return handleError(error); }
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const raw = await requestJson(request, maxCalendarBodyBytes);
    if (raw.action === "preview") return json(await previewCash(db, identity, raw));
    if (raw.action === "save") {
      const result = await saveCash(db, identity, raw);
      return json(result, result.duplicate ? 200 : 201);
    }
    if (raw.action === "focus") return json(await setCashFocus(db, identity, raw));
    throw new ServiceError(400, "Geçerli bir nakit takvimi işlemi seçin.");
  } catch (error) { return handleError(error); }
}
