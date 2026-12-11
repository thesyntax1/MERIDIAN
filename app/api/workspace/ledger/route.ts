import type { NextRequest } from "next/server";
import { json } from "@/server/http";
import { ledgerSession, ledgerFailure } from "@/server/ledger/http";
import { readLedgerView } from "@/server/ledger/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    return json(await readLedgerView(db, identity, request.nextUrl.searchParams));
  } catch (error) { return ledgerFailure(error); }
}
