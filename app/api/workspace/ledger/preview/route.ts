import type { NextRequest } from "next/server";
import { json } from "@/server/http";
import { ledgerInput, ledgerFailure } from "@/server/ledger/http";
import { previewLedger } from "@/server/ledger/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { db, identity, input } = await ledgerInput(request);
    return json(await previewLedger(db, identity, input));
  } catch (error) { return ledgerFailure(error); }
}
