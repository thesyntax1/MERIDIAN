import "../../purchases.css";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PurchaseWorkbench } from "@/components/purchases/workbench";
export const metadata: Metadata = { title: "Tedarik defteri", description: "Fonlanan alım, belgeli tedarikçi teyidi, kısmi teslimat ve açık gelişler." };
export default function Page() { return <Suspense fallback={<div className="panel ledger-loading">Tedarik defteri hazırlanıyor…</div>}><PurchaseWorkbench /></Suspense>; }
