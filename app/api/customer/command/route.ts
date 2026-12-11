import type { NextRequest } from "next/server";
import { CommandError } from "@/lib/command/model";
import { changeCustomerCommand, readCustomerCommand } from "@/server/command";
import { customerFailure } from "@/server/customer-http";
import { assertCustomerEnabled } from "@/server/customer-policy";
import { assertSameOrigin, json, requestJson, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const failure = (error: unknown) => error instanceof CommandError ? json({ error: error.message }, error.status) : customerFailure(error, "command");
export async function GET(request: NextRequest) {
  try {
    assertCustomerEnabled();
    const { db, identity } = await scopedWorkspace(request);
    return json(await readCustomerCommand(db, identity, request.nextUrl.searchParams));
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertCustomerEnabled(); assertSameOrigin(request);
    const { db, identity } = await scopedWorkspace(request);
    const result = await changeCustomerCommand(db, identity, await requestJson(request, 8_192));
    return json(result, result.duplicate ? 200 : 201);
  } catch (error) { return failure(error); }
}
