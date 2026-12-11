import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductDeepLink } from "@/components/product-deep-link";
import { ProfitPage } from "@/components/financial";
import { AnomaliesPage, IntelligencePage, InventoryPage, ReconciliationPage } from "@/components/operations";
import { SimulatorPage } from "@/components/planning";
import { IntegrationsPage } from "@/components/data-hub";
import { navigation } from "@/components/navigation";
import { PageHeading, TextLink } from "@/components/ui";

const modules = navigation.filter((nav) => ["karlilik", "stok", "mutabakat", "anomaliler", "simulator", "entegrasyonlar", "intelligence"].includes(nav.key));
export const dynamicParams = false;
export function generateStaticParams() { return modules.map(({ key }) => ({ module: key })); }

type PageProps = { params: Promise<{ module: string }> };
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { module } = await params;
  return { title: modules.find((item) => item.key === module)?.label ?? "Sayfa bulunamadı" };
}

export default async function WorkspaceModule({ params }: PageProps) {
  const { module } = await params;
  switch (module) {
    case "karlilik": return <div className="page-flow"><PageHeading eyebrow="TRUE PROFIT ENGINE" title="Kârlılık analizi" subtitle="İadeden vergiye tüm kayıtlı giderleri ürün ve kanal bazında görün." channel period exportButton><TextLink href="/finans-defteri">Olay bazlı finans defteri</TextLink></PageHeading><ProfitPage /><Suspense fallback={null}><ProductDeepLink /></Suspense></div>;
    case "stok": return <InventoryPage />;
    case "mutabakat": return <ReconciliationPage />;
    case "anomaliler": return <AnomaliesPage />;
    case "simulator": return <SimulatorPage />;
    case "entegrasyonlar": return <IntegrationsPage />;
    case "intelligence": return <IntelligencePage />;
    default: notFound();
  }
}
