import type { NextRequest } from "next/server";
import { OrderReadError } from "@/lib/ledger/orders";
import { json, privateHeaders } from "@/server/http";
import { ledgerFailure, ledgerSession } from "@/server/ledger/http";
import { readLedgerAudit } from "@/server/ledger/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    const result = await readLedgerAudit(db, identity, request.nextUrl.searchParams);
    if (result.format === "json") return json(result.view);
    return new Response(result.csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${result.filename}"` } });
  } catch (error) {
    if (error instanceof OrderReadError) return json({ error: error.message }, error.status);
    return ledgerFailure(error);
  }
}
