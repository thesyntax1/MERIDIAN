import type { NextRequest } from "next/server";
import { assertSameOrigin, authorized, handleError, json, requestJson } from "@/server/http";
import { saveImport } from "@/server/workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await authorized(request);
    // JSON escaping may expand the file. The normalized CSV parser applies its own 580 KB cap.
    const input = await requestJson(request, 1_200_000);
    const result = await saveImport(db, identity, input);
    return json(result, result.duplicate ? 200 : 201);
  } catch (error) { return handleError(error); }
}
