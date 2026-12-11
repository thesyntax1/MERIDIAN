"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronDown, Download, Layers2, SearchX, X, type LucideIcon } from "lucide-react";
import { channels, periodLabel, type ChannelFilter, type WindowDays } from "@/lib/commerce";
import { useWorkspace } from "./workspace";

export function BrandMark({ size = 26 }: { size?: number }) {
  return <svg viewBox="0 0 44 44" width={size} height={size} fill="none" aria-hidden="true">
    <path d="M22 2.5v39M2.5 22h39M8.5 35.5l27-27m-27 0 27 27" stroke="currentColor" strokeWidth="1.28" strokeLinecap="round" />
    <path fill="currentColor" d="m22 6.5 5.4 10.1L37.5 22l-10.1 5.4L22 37.5l-5.4-10.1L6.5 22l10.1-5.4z" />
    <circle cx="22" cy="22" r="2.5" className="brand-mark-core" />
  </svg>;
}

export function Popover({ trigger, label, className = "", children, align = "end" }: {
  trigger: ReactNode; label?: string; className?: string; children: (close: () => void) => ReactNode; align?: "end" | "start" | "up";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) { if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpen(false); }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); button.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div ref={ref} className="popover-anchor">
    <button ref={button} type="button" className={className} aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>{trigger}</button>
    {open && <div id={id} className={`popover popover-${align}`}>{children(() => { setOpen(false); button.current?.focus(); })}</div>}
  </div>;
}

export function Dialog({ title, description, onClose, children, variant = "center", icon: Icon }: {
  title: string; description?: string; onClose: () => void; children: ReactNode; variant?: "center" | "drawer" | "search"; icon?: LucideIcon;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || el.open) return;
    const previousFocus = document.activeElement;
    el.showModal();
    el.querySelector<HTMLElement>("[data-dialog-autofocus]")?.focus({ preventScroll: true });
    return () => {
      if (el.open) el.close();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected && document.activeElement === document.body && !document.querySelector("dialog[open]")) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);
  return <dialog ref={ref} className={`dialog dialog-${variant}`} aria-labelledby={titleId} aria-describedby={description ? descId : undefined}
    onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.currentTarget === event.target) onClose(); }}>
    <div className="dialog-inner">
      <div className="dialog-head">
        <div>{Icon && <span className="section-icon"><Icon size={19} /></span>}<h2 id={titleId}>{title}</h2>{description && <p id={descId}>{description}</p>}</div>
        <button type="button" className="icon-button icon-outlined" onClick={onClose} aria-label="Kapat"><X size={19} /></button>
      </div>
      {children}
    </div>
  </dialog>;
}

export function PeriodSelect({ payment = false }: { payment?: boolean }) {
  const { report, paymentPeriod, days, setDays } = useWorkspace();
  const period = payment ? paymentPeriod : report.period;
  return <Popover className="button button-neutral date-button" label={`Tarih aralığı: ${periodLabel(period.start, period.end)}`} trigger={<><CalendarDays size={15} /><span>{periodLabel(period.start, period.end)}</span><ChevronDown className="button-chevron" size={14} /></>}>
    {(close) => <div className="menu-list"><div className="menu-label">Rapor dönemi</div>{([1, 7, 30, 90] as WindowDays[]).map((value) => <button key={value} type="button" aria-pressed={days === value} onClick={() => { setDays(value); close(); }}><span>{value === 1 ? "Son veri günü" : `Son ${value} gün`}</span>{days === value && <Check size={16} />}</button>)}<div className="menu-note">Yeterli geçmiş varsa hemen önceki eşit uzunluktaki dönemle karşılaştırılır.</div></div>}
  </Popover>;
}

export function ChannelSelect({ compact = false }: { compact?: boolean }) {
  const { channel, setChannel } = useWorkspace();
  return <Popover className={`button button-neutral ${compact ? "button-compact" : ""}`} label={`Kanal: ${channel === "all" ? "Tüm kanallar" : channel}`} trigger={<><Layers2 size={15} /><span>{channel === "all" ? "Tüm kanallar" : channel}</span><ChevronDown className="button-chevron" size={13} /></>}>
    {(close) => <div className="menu-list"><div className="menu-label">Satış kanalı</div>{(["all", ...channels] as ChannelFilter[]).map((value) => <button key={value} type="button" aria-pressed={channel === value} onClick={() => { setChannel(value); close(); }}><span>{value === "all" ? "Tüm kanallar" : value}</span>{channel === value && <Check size={16} />}</button>)}</div>}
  </Popover>;
}

export function PageHeading({ eyebrow, title, subtitle, period = false, exportButton = false, channel = false, paymentPeriod = false, children }: {
  eyebrow: string; title: string; subtitle: string; period?: boolean; exportButton?: boolean; channel?: boolean; paymentPeriod?: boolean; children?: ReactNode;
}) {
  const { exportReport, exporting, report } = useWorkspace();
  return <section className="page-heading">
    <div className="page-heading-text"><div className="eyebrow"><span />{eyebrow}</div><h1>{title}</h1><p>{subtitle}</p></div>
    {(period || channel || exportButton || children) && <div className="page-tools">
      {channel && <ChannelSelect />}{period && <PeriodSelect payment={paymentPeriod} />}
      {exportButton && <button type="button" className="button button-primary report-download" title="Raporu indir" onClick={exportReport} disabled={report.products.length === 0 || exporting}><Download size={16} /> <span>{exporting ? "Hazırlanıyor…" : "Raporu indir"}</span></button>}
      {children}
    </div>}
  </section>;
}

export function EmptyState({ title, text, icon: Icon = SearchX, link }: { title: string; text: string; icon?: LucideIcon; link?: { href: string; label: string } }) {
  return <div className="empty-state"><span className="section-icon"><Icon size={23} /></span><h3>{title}</h3><p>{text}</p>{link && <Link href={link.href} prefetch={false} className="button button-neutral">{link.label}<ArrowRight size={15} /></Link>}</div>;
}

export function SectionTitle({ title, caption, children }: { title: string; caption?: string; children?: ReactNode }) {
  return <div className="panel-head"><div><h2>{title}</h2>{caption && <p>{caption}</p>}</div>{children}</div>;
}

export function TextLink({ href, children, externalArrow = false }: { href: string; children: ReactNode; externalArrow?: boolean }) {
  return <Link className="text-link" href={href} prefetch={false}>{children}{externalArrow ? <ArrowUpRight size={15} /> : <ArrowRight size={15} />}</Link>;
}
