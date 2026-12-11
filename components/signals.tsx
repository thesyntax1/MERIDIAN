import { Package, ReceiptText, TriangleAlert } from "lucide-react";
import type { Action } from "@/lib/actions";

export const actionTypeLabels = { margin: "Kârlılık", stock: "Stok", payment: "Mutabakat" };
export const actionTone = { margin: "red", stock: "amber", payment: "blue" } as const;

export function SignalIcon({ type }: { type: Action["type"] }) {
  const Icon = type === "margin" ? TriangleAlert : type === "stock" ? Package : ReceiptText;
  return <span className={`signal-icon signal-${actionTone[type]}`}><Icon size={17} strokeWidth={1.8} /></span>;
}
