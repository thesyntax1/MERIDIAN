import { Suspense } from "react";
import type { Metadata } from "next";
import { OperationsCenter } from "@/components/ops-center";
export const metadata: Metadata = { title: "Operasyon merkezi", description: "Finans, stok, nakit ve tedarik bulguları için izlenebilir inceleme kuyruğu." };
export default function Page() { return <Suspense fallback={<div className="panel ledger-loading" role="status">Operasyon merkezi hazırlanıyor…</div>}><OperationsCenter /></Suspense>; }
