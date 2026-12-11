import type { Metadata } from "next";
import { CustomerWorkspace } from "@/components/customer/workspace";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import { customerEnabled } from "@/server/customer-policy";
import "../customer.css";

export const metadata: Metadata = { title: "Private workspace", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function PrivateWorkspacePage() {
  return <><SiteHeader /><main id="main" tabIndex={-1}><CustomerWorkspace enabled={customerEnabled()} /></main><SiteFooter /></>;
}
