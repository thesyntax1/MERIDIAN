import type { Metadata } from "next";
import { readImportLink } from "@/lib/close-intake";
import { CustomerWorkspace } from "@/components/customer/workspace";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import { customerEnabled } from "@/server/customer-policy";
import "../../customer.css";
import "../../command.css";

export const metadata: Metadata = { title: "Private decision desk", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default async function PrivateDecisionDesk({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const enabled = customerEnabled();
  const importLink = enabled ? readImportLink(await searchParams, new Date().toISOString().slice(0, 10)) : null;
  return <><SiteHeader /><main id="main" tabIndex={-1}><CustomerWorkspace enabled={enabled} command importLink={importLink} /></main><SiteFooter /></>;
}
