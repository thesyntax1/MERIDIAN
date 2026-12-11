import type { NextRequest } from "next/server";
import { json } from "@/server/http";
import { ledgerInput, ledgerFailure } from "@/server/ledger/http";
import { commitLedger } from "@/server/ledger/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { db, identity, input } = await ledgerInput(request);
    const result = await commitLedger(db, identity, input);
    return json(result, result.receipt ? 201 : 200);
  } catch (error) { return ledgerFailure(error); }
}
