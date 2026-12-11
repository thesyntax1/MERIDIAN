import type { NextRequest } from "next/server";
import { privateHeaders } from "@/server/http";
import { ledgerSession, ledgerFailure } from "@/server/ledger/http";
import { exportLedger } from "@/server/ledger/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await ledgerSession(request);
    const result = await exportLedger(db, identity, request.nextUrl.searchParams);
    return new Response(result.text, { headers: {
      ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${result.name}"`, "X-Meridian-Ledger-Version": String(result.version),
    } });
  } catch (error) { return ledgerFailure(error); }
}
