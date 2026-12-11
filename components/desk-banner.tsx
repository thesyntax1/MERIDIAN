import Link from "next/link";
import { ArrowUpRight, LockKeyhole, type LucideIcon } from "lucide-react";

type DeskTone = "finance" | "stock" | "ops" | "cash" | "purchases";

/** The sample workbenches are always visibly separate from the private workspace. */
export function DeskBanner({ tone, label, title, text, icon: Icon, showLink = true }: {
  tone: DeskTone; label: string; title: string; text: string; icon: LucideIcon; showLink?: boolean;
}) {
  return <section className={`panel desk-banner desk-banner-${tone}`}>
    <span className="desk-banner-icon"><Icon size={22} strokeWidth={1.65} /></span>
    <div className="desk-banner-copy"><span className="desk-banner-kicker">ÖRNEK <span aria-hidden="true">·</span> {label}</span><h2>{title}</h2><p>{text}</p></div>
    {showLink && <Link href="/calisma-alani" prefetch={false} className="button button-neutral desk-banner-link"><LockKeyhole size={14} /> Özel alanı aç <ArrowUpRight size={14} className="desk-banner-arrow" /></Link>}
  </section>;
}
