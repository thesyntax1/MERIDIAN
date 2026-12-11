import { EmptyState } from "@/components/ui";

export default function NotFound() {
  return <section className="panel"><EmptyState title="Bu sayfa bulunamadı" text="Aradığınız görünüm taşınmış veya adresi değişmiş olabilir." link={{ href: "/genel-bakis", label: "Genel bakışa dön" }} /></section>;
}
