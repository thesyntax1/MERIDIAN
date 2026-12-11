"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useWorkspace } from "./workspace";

export function ProductDeepLink() {
  const sku = useSearchParams().get("sku");
  const { setDetail } = useWorkspace();
  useEffect(() => { if (sku) setDetail({ type: "product", id: sku }); }, [sku, setDetail]);
  return null;
}
