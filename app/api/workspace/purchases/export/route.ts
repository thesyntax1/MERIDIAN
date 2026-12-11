import type { NextRequest } from "next/server";
import { purchaseCsv, purchaseExports, type PurchaseExport } from "@/lib/purchases/export";
import { ServiceError } from "@/server/auth";
import { handleError, privateHeaders, scopedWorkspace } from "@/server/http";
import { exportIncoming, readPurchaseExport } from "@/server/purchases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = (name: string) => ({ ...privateHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` });
export async function GET(request: NextRequest) {
  try {
    const { db, identity } = await scopedWorkspace(request);
    const params = request.nextUrl.searchParams, report = params.get("report") as PurchaseExport;
    if (!purchaseExports.includes(report)) throw new ServiceError(400, "Geçerli bir tedarik CSV türü seçin.");
    if (report === "incoming") {
      const inbound = await exportIncoming(db, identity, params.get("inventory") ?? "");
      return new Response(inbound.file.csv, { headers: { ...headers(`meridian-acik-alim-${inbound.cut}.csv`), "X-Meridian-Excluded-Sku-Lines": String(inbound.basis.excluded), "X-Meridian-Cut": inbound.cut, "X-Meridian-Purchase-Evidence": inbound.basis.evidenceSha256 } });
    }
    const order = await readPurchaseExport(db, identity, params.get("order") ?? "", params.get("revision"));
    return new Response(purchaseCsv(order, report), { headers: { ...headers(`meridian-tedarik-${report}-v${order.revision}.csv`), "X-Meridian-Purchase-Revision": String(order.revision) } });
  } catch (error) { return handleError(error); }
}
