import { Suspense } from "react";
import type { Metadata } from "next";
import { OrdersDesk } from "@/components/orders-desk";
import "../../orders.css";

export const metadata: Metadata = { title: "Sipariş zekâsı", description: "Kayıtlı sipariş sonucunu indirim, iade, gider ve özgün defter kayıtlarıyla açıklayın." };
export default function Page() {
  return <Suspense fallback={<div className="panel ledger-loading" role="status">Sipariş zekâsı hazırlanıyor…</div>}><OrdersDesk /></Suspense>;
}
