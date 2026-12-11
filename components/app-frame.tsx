"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Shell } from "./shell";
import { WorkspaceProvider } from "./workspace";

export function AppFrame({ children }: { children: ReactNode }) {
  const path = usePathname();
  // Public offer and printable proposal must not boot a private workspace or call its APIs.
  if (path === "/pilot" || path === "/pilot/teklif") return children;
  return <WorkspaceProvider><Shell>{children}</Shell></WorkspaceProvider>;
}
