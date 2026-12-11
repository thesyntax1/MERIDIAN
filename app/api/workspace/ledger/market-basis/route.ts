import type { NextRequest } from "next/server";
import { OrderReadError } from "@/lib/ledger/orders";
import { json, scopedWorkspace } from "@/server/http";
import { ledgerFailure } from "@/server/ledger/http";
import { readMarketBasis } from "@/server/ledger/market-basis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    return json(await readMarketBasis(db, identity, request.nextUrl.searchParams));
  } catch (error) {
    return error instanceof OrderReadError ? json({ error: error.message }, error.status) : ledgerFailure(error);
  }
}
