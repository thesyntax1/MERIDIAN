import type { NextRequest } from "next/server";
import { customerFailure } from "@/server/customer-http";
import { customerIntake, readCustomerLedger } from "@/server/customer-ledger";
import { assertCustomerEnabled } from "@/server/customer-policy";
import { json, scopedWorkspace } from "@/server/http";
import { ledgerInput } from "@/server/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    assertCustomerEnabled();
    const { db, identity } = await scopedWorkspace(request);
    return json(await readCustomerLedger(db, identity, request.nextUrl.searchParams));
  } catch (error) { return customerFailure(error, "ledger"); }
}
export async function POST(request: NextRequest) {
  try {
    assertCustomerEnabled();
    const { db, identity, input } = await ledgerInput(request);
    const result = await customerIntake(db, identity, input);
    return json(result, result.action === "commit" && result.saved.receipt ? 201 : 200);
  } catch (error) { return customerFailure(error, "ledger"); }
}
