import type { NextRequest } from "next/server";
import { OrderReadError } from "@/lib/ledger/orders";
import { json, privateHeaders } from "@/server/http";
import { ledgerFailure, ledgerSession } from "@/server/ledger/http";
import { readPlanning } from "@/server/ledger/planning";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    const r = await readPlanning(db, identity, request.nextUrl.searchParams);
    return r.format === "json" ? json(r.view) : new Response(r.csv, { headers: { ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${r.filename}"` } });
  } catch (error) {
    return error instanceof OrderReadError ? json({ error: error.message }, error.status) : ledgerFailure(error);
  }
}
