"use client";

import { Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ArrowRight, ArrowUpRight, Bell, Building2, CheckCircle2, ChevronRight, ChevronsUpDown, Database,
  Ellipsis, LockKeyhole, Menu, PanelLeft, Search, Sparkles, X,
} from "lucide-react";
import { analysisMode } from "@/lib/analysis/query";
import { dateLabel } from "@/lib/commerce";
import { AppearanceMenu, useAppearance } from "./appearance";
import { BrandMark, Popover } from "./ui";
import { mobileNavigation, navigation, navigationGroups, type Module } from "./navigation";
import { useWorkspace } from "./workspace";

const DetailPanel = dynamic(() => import("./details").then((m) => m.DetailPanel), { ssr: false, loading: () => <div className="overlay-loading" role="status">Ayrıntı açılıyor…</div> });
const QuickSearch = dynamic(() => import("./quick-search").then((m) => m.QuickSearch), { ssr: false, loading: () => <div className="overlay-loading" role="status">Arama açılıyor…</div> });

const sourceLabels = { private: "Özel veri", demo: "Örnek veri", local: "Yerel veri", loading: "Alan okunuyor", unbound: "Bağlı değil" } as const;
function SourceTag({ mode }: { mode: keyof typeof sourceLabels }) {
  return <Link href="/entegrasyonlar" prefetch={false} className={`source-tag source-${mode}`} title="Veri kaynaklarını yönet"><span />{sourceLabels[mode]}</Link>;
}
function ControlSourceTag({ workspace, ready }: { workspace?: string; ready: boolean }) {
  const mode = analysisMode(useSearchParams(), workspace, ready);
  return <SourceTag mode={mode === "invalid" || mode === "mismatch" ? "unbound" : mode} />;
}
const scopedControl = new Set<Module>(["kapanis-kontrolu", "kontrol-dosyasi", "gider-atlasi", "satis-koprusu", "maliyet-nabzi"]);

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const current = navigation.find((item) => item.href === pathname) ?? navigation[0];
  const { isDemo, snapshot, signupAllowed, openActions, source, detail, setDetail, toast, setToast } = useWorkspace();
  const workspaceName = snapshot?.workspace.name ?? "Atlas Commerce";
  const displayAccount = snapshot?.workspace.email ?? "Deniz Kaya";
  const workspaceMode = snapshot ? "Özel çalışma alanı" : isDemo ? "Demo çalışma alanı" : "Yerel çalışma alanı";
  const [search, setSearch] = useState(false);
  const [mobile, setMobile] = useState(false);
  const look = useAppearance();
  const collapsed = look.appearance.collapsed;
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  function closeMobile() {
    setMobile(false);
    window.requestAnimationFrame(() => mobileToggle.current?.focus());
  }
  function closeSearch() {
    setSearch(false);
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body && !document.querySelector("dialog[open]")) searchTrigger.current?.focus();
    });
  }
  function keepMobileFocus(event: ReactKeyboardEvent<HTMLElement>) {
    if (!mobile) return;
    if (event.key === "Escape" && !event.currentTarget.querySelector("button[aria-expanded='true']")) {
      event.preventDefault();
      closeMobile();
    }
    if (event.key !== "Tab") return;
    const targets = [...event.currentTarget.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)")].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
    const first = targets[0], last = targets.at(-1);
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k" || event.repeat) return;
      if (document.querySelector("dialog[open]") && !search) return;
      event.preventDefault();
      if (search) closeSearch();
      else { setMobile(false); setDetail(null); setSearch(true); }
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [search, setDetail]);
  useEffect(() => {
    if (!mobile) return;
    const closeIfWide = window.matchMedia("(min-width: 961px)");
    const reset = () => { if (closeIfWide.matches) setMobile(false); };
    closeIfWide.addEventListener("change", reset);
    closeButton.current?.focus();
    return () => closeIfWide.removeEventListener("change", reset);
  }, [mobile]);

  function navItems(keys: readonly Module[]) {
    return keys.flatMap((key) => navigation.filter((item) => item.key === key)).map(({ key, href, label, icon: Icon }) => <Link
      href={href} prefetch={false} key={key} aria-label={label} title={collapsed ? label : undefined} className={`nav-link ${current.key === key ? "nav-active" : ""}`}
      aria-current={current.key === key ? "page" : undefined} onClick={() => { setMobile(false); setDetail(null); }}>
      <Icon size={17} strokeWidth={1.75} /><span>{label}</span>
      {key === "anomaliler" && openActions.length > 0 && <small className="nav-count">{openActions.length}</small>}
    </Link>);
  }

  return <div className={`shell${mobile ? " mobile-open" : ""}`}>
    <a href="#main-content" className="skip-link" tabIndex={mobile ? -1 : undefined}>İçeriğe atla</a>
    {mobile && <div className="mobile-overlay" aria-hidden="true" onClick={closeMobile} />}
    <aside id="workspace-sidebar" className="sidebar" role={mobile ? "dialog" : undefined} aria-modal={mobile ? true : undefined} aria-label="Çalışma alanı menüsü" onKeyDown={keepMobileFocus}>
      <div className="sidebar-top">
        <Link href="/genel-bakis" prefetch={false} className="brand" aria-label="Meridian ana sayfa" onClick={() => setMobile(false)}>
          <span className="brand-emblem"><BrandMark /></span>
          <span className="brand-text"><strong>MERIDIAN</strong><small>COMMERCE INTELLIGENCE</small></span>
        </Link>
        <div className="sidebar-tools">
          <AppearanceMenu {...look} />
          <button ref={closeButton} className="icon-button sidebar-close" type="button" aria-label="Menüyü kapat" onClick={closeMobile}><X size={20} /></button>
        </div>
      </div>
      <div className="sidebar-workspace">
        <Popover className="workspace-trigger" label={`Çalışma alanı: ${workspaceName}`} align="start" trigger={<>
          <span className="workspace-icon"><Building2 size={17} strokeWidth={1.75} /></span><span className="workspace-label"><strong title={workspaceName}>{workspaceName}</strong><small>{workspaceMode}</small></span><ChevronsUpDown size={14} className="workspace-chevron" />
        </>}>
          {(close) => <div className="menu-list workspace-menu"><span className="menu-label">Çalışma alanı</span><div className="workspace-menu-active"><span>{workspaceName}</span><CheckCircle2 size={16} /></div><Link href="/entegrasyonlar" prefetch={false} onClick={() => { close(); setMobile(false); }}><Database size={16} /> Veri kaynaklarını yönet</Link><Link href="/calisma-alani" prefetch={false} onClick={() => { close(); setMobile(false); }}><LockKeyhole size={16} />{snapshot ? "Özel alan hesabı" : "Özel çalışma alanı aç"}</Link></div>}
        </Popover>
      </div>
      <nav className="nav-menu" aria-label="Ana gezinme">
        {navigationGroups.map(({ label, keys }) => <div className="nav-group" key={label}><div className="nav-label">{label}</div>{navItems(keys)}</div>)}
      </nav>
      <div className="sidebar-bottom">
        <Link href="/intelligence" prefetch={false} aria-label="Meridian Intelligence" className={`sidebar-intelligence ${current.key === "intelligence" ? "intel-active" : ""}`} aria-current={current.key === "intelligence" ? "page" : undefined} onClick={() => setMobile(false)}>
          <span className="intelligence-mark"><Sparkles size={17} strokeWidth={1.75} /></span><span className="sidebar-intel-copy"><strong>Meridian Intelligence</strong><small>İçgörü merkezi</small></span><ArrowUpRight size={13} className="sidebar-intel-arrow" />
        </Link>
        <div className="profile-area">
          <Popover className="profile-trigger" label={`${displayAccount}, çalışma alanı sahibi`} align="up" trigger={<>
            <span className="avatar">{snapshot ? displayAccount.slice(0, 2).toUpperCase() : "DK"}</span><span className="profile-label"><strong title={displayAccount}>{displayAccount}</strong><small>Çalışma alanı sahibi</small></span><Ellipsis size={17} className="profile-ellipsis" />
          </>}>
            {(close) => <div className="menu-list workspace-menu"><span className="menu-label">{snapshot ? "Özel çalışma alanı hesabı" : "Yerel profil · Atlas Commerce"}</span><Link href="/entegrasyonlar" prefetch={false} onClick={() => { close(); setMobile(false); }}><Database size={16} /> Veri kaynakları</Link><Link href="/calisma-alani" prefetch={false} onClick={() => { close(); setMobile(false); }}><LockKeyhole size={16} /> Hesap ve oturum</Link><button type="button" onClick={() => { close(); setMobile(false); setSearch(true); }}><Search size={16} /> Hızlı arama</button></div>}
          </Popover>
        </div>
      </div>
    </aside>
    <div className="main-shell" inert={mobile}>
      <header className="topbar">
        <div className="breadcrumbs">
          <button type="button" className="icon-button collapse-toggle" title={collapsed ? "Kenar çubuğunu genişlet" : "Kenar çubuğunu daralt"} aria-label={collapsed ? "Kenar çubuğunu genişlet" : "Kenar çubuğunu daralt"} onClick={() => look.update({ collapsed: !collapsed })}><PanelLeft size={18} strokeWidth={1.75} /></button>
          <button type="button" ref={mobileToggle} className="icon-button mobile-toggle" aria-label="Menüyü aç" aria-haspopup="dialog" aria-expanded={mobile} aria-controls="workspace-sidebar" onClick={() => setMobile(!mobile)}><Menu size={22} /></button>
          <span className="topbar-divider" />
          <Link href="/genel-bakis" prefetch={false} className="bread-root">Çalışma alanı</Link><ChevronRight className="bread-separator" size={13} /><span className="bread-current">{current.label}</span>
        </div>
        <div className="header-tools">
          <button type="button" ref={searchTrigger} className="search-trigger" onClick={() => setSearch(true)} aria-label="Hızlı ara" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"><Search size={16} strokeWidth={1.85} /><span>Hızlı ara</span><kbd>⌘ / Ctrl K</kbd></button>
          <span className="topbar-divider tools-divider" />
          <div className="appearance-desktop"><AppearanceMenu {...look} /></div>
          <Popover label={openActions.length ? `Bildirimler, ${openActions.length} açık aksiyon` : "Bildirimler"} className="icon-button notification-trigger" trigger={<><Bell size={19} strokeWidth={1.75} />{openActions.length > 0 && <i />}</>}>
            {(close) => <div className="notifications"><div className="notifications-head"><strong>Bildirimler</strong><span className="badge badge-green">{openActions.length} açık</span></div>
              {openActions.length === 0 ? <div className="notification-empty">Yeni bildiriminiz yok.</div> : openActions.slice(0, 4).map((action) => <button type="button" className="notification-row" key={action.id} onClick={() => { close(); setDetail({ type: "action", id: action.id }); }}><span><strong>{action.title}</strong><small>{action.subject}</small></span><ChevronRight size={15} /></button>)}
              <div className="notifications-foot"><Link href="/anomaliler" prefetch={false} className="text-link" onClick={close}>Aksiyon merkezine git <ArrowRight size={14} /></Link></div>
            </div>}
          </Popover>
          {current.key === "pazar-acilimi" ? <span className="source-tag source-unbound" title="Tahmini pazar planı · maliyet dayanağı yalnız okunur"><span />Varsayım</span> : scopedControl.has(current.key) ? <Suspense fallback={<SourceTag mode="loading" />}><ControlSourceTag workspace={snapshot?.workspace.id} ready={!!snapshot || signupAllowed !== null} /></Suspense>
            : <SourceTag mode={snapshot ? "private" : isDemo ? "demo" : "local"} />}
        </div>
      </header>
      <main id="main-content" className="main-content" tabIndex={-1}>{children}
        <footer className="app-footer"><span><span className="footer-brand">MERIDIAN</span><span className="footer-rule" /> Commerce Intelligence</span><span><Database size={13} /> {current.key === "pazar-acilimi" ? "Pazar tahmini · Deftere yazılmaz" : ["brifing", "kar-denetimi", "urun-kararlari", "karar-defteri", "kanal-radari", "iade-mercegi", "defter-surumleri", "urun-portfoyu", "sepet-laboratuvari", "maliyet-tamamlama", "satis-ritmi", "paket-planlayici", "hedef-pusulasi", "kapanis-kontrolu", "kontrol-dosyasi", "gider-atlasi", "satis-koprusu", "maliyet-nabzi", "finans-defteri", "siparis-zekasi", "stok-planlayici", "operasyon-merkezi", "nakit-takvimi", "tedarik-defteri"].includes(current.key) ? "Dayanak ve kesim bilgisi raporda" : snapshot && !source.entries.length ? "Satış verisi bekleniyor" : `${isDemo ? "Örnek veri kesimi" : "Son satış tarihi"}: ${dateLabel(source.endDate, true)}`}</span></footer>
      </main>
      <nav className="mobile-dock" aria-label="Mobil kısayollar">{mobileNavigation.map(({ key, label }) => {
        const item = navigation.find((n) => n.key === key)!;
        const Icon = item.icon;
        return <Link key={key} href={item.href} prefetch={false} aria-current={key === current.key ? "page" : undefined} onClick={() => setDetail(null)}><span><Icon size={19} strokeWidth={1.75} /></span><small>{label}</small></Link>;
      })}</nav>
    </div>
    {search && <QuickSearch onClose={closeSearch} />}
    {detail && <DetailPanel />}
    {toast && <div className="toast" role="status" inert={mobile}><CheckCircle2 size={19} /><span>{toast}</span><button type="button" className="icon-button" aria-label="Bildirimi kapat" onClick={() => setToast("")}><X size={16} /></button></div>}
  </div>;
}
