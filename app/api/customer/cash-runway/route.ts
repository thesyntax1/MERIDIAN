import type { NextRequest } from "next/server";
import { CommandError } from "@/lib/command/model";
import { changeCustomerRunway, readCustomerRunway, runwayBodyLimit } from "@/server/customer-runway";
import { customerFailure } from "@/server/customer-http";
import { assertCustomerEnabled } from "@/server/customer-policy";
import { assertSameOrigin, json, requestJson, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (error: unknown) => error instanceof CommandError ? json({ error: error.message }, error.status) : customerFailure(error, "runway");

export async function GET(request: NextRequest) {
  try {
    assertCustomerEnabled();
    const { db, identity } = await scopedWorkspace(request);
    return json(await readCustomerRunway(db, identity, request.nextUrl.searchParams));
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertCustomerEnabled(); assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const result = await changeCustomerRunway(db, identity, await requestJson(request, runwayBodyLimit));
    return json(result, "calendar" in result && !result.duplicate ? 201 : 200);
  } catch (error) { return failure(error); }
}
