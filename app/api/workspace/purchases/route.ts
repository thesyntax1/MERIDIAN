import type { NextRequest } from "next/server";
import { createPurchase, movePurchase, readPurchaseView } from "@/server/purchases";
import { ServiceError } from "@/server/auth";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    return json(await readPurchaseView(db, identity, request.nextUrl.searchParams));
  } catch (error) { return handleError(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const raw = await requestJson(request, 9_000);
    const result = raw.action === "draft" ? await createPurchase(db, identity, raw) : raw.action === "move" ? await movePurchase(db, identity, raw) : null;
    if (!result) throw new ServiceError(400, "Geçerli bir tedarik işlemi seçin.");
    return json(result, result.duplicate ? 200 : 201);
  } catch (error) { return handleError(error); }
}
