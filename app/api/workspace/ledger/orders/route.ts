import type { NextRequest } from "next/server";
import { OrderReadError } from "@/lib/ledger/orders";
import { json } from "@/server/http";
import { ledgerFailure, ledgerSession } from "@/server/ledger/http";
import { readLedgerOrders } from "@/server/ledger/orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    return json(await readLedgerOrders(db, identity, request.nextUrl.searchParams));
  } catch (error) {
    if (error instanceof OrderReadError) return json({ error: error.message }, error.status);
    return ledgerFailure(error);
  }
}
