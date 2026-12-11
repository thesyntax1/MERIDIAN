import type { NextRequest } from "next/server";
import { cashCsv, cashExports, type CashExport } from "@/lib/cash/export";
import { ServiceError } from "@/server/auth";
import { readCashCalendar } from "@/server/cash";
import { handleError, privateHeaders, scopedWorkspace } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const mode = (request.nextUrl.searchParams.get("report") ?? "daily") as CashExport;
    if (!cashExports.includes(mode)) throw new ServiceError(400, "Günlük takvim veya satır dayanağı seçin.");
    const saved = await readCashCalendar(db, identity, request.nextUrl.searchParams.get("scenario") ?? "");
    return new Response(cashCsv(saved.report, mode, saved), { headers: { ...privateHeaders,
      "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="meridian-nakit-${mode}-${saved.report.settings.asOf}.csv"`, "X-Meridian-Cash-Calendar": saved.receipt.id,
    } });
  } catch (error) { return handleError(error); }
}
