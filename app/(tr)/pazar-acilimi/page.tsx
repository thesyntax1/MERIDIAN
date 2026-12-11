import type { Metadata } from "next";
import { Suspense } from "react";
import { ExpansionDesk } from "@/components/expansion/desk";
import "../../expansion.css";

export const metadata: Metadata = {
  title: "Pazar açılımı",
  description: "Sabit ürün maliyetinden çok para birimli pazar kıyasına, bütçeli denemeye ve lansman hazırlığına.",
};
export default function Page() { return <Suspense fallback={<p className="panel ledger-loading" role="status">Pazar masası hazırlanıyor…</p>}><ExpansionDesk /></Suspense>; }
