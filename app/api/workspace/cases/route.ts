import type { NextRequest } from "next/server";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "@/server/http";
import { changeCase, readCase, readCases } from "@/server/cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const key = request.nextUrl.searchParams.get("case");
    return json(key !== null ? await readCase(db, identity, key) : await readCases(db, identity, request.nextUrl.searchParams));
  } catch (error) { return handleError(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const result = await changeCase(db, identity, await requestJson(request, 5_000));
    return json(result, result.duplicate ? 200 : 201);
  } catch (error) { return handleError(error); }
}
