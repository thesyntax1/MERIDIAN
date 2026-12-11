import Link from "next/link";
import { ArrowRight } from "lucide-react";

export function MeridianBrand() {
  return (
    <Link href="/" prefetch={false} className="en-brand" aria-label="Meridian home">
      <span className="en-mark" aria-hidden="true">
        <svg width="21" height="21" viewBox="0 0 32 32" fill="none">
          <path d="M16 1v30M1 16h30M5.4 5.4l21.2 21.2m0-21.2L5.4 26.6" stroke="currentColor" strokeWidth=".9" />
          <path d="M16 3.5l4.5 8 8 4.5-8 4.5-4.5 8-4.5-8-8-4.5 8-4.5 4.5-8Z" fill="currentColor" />
          <circle cx="16" cy="16" r="2" fill="#223628" />
        </svg>
      </span>
      <span>MERIDIAN</span>
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="en-header en-dark">
      <a className="en-skip" href="#main">Skip to content</a>
      <div className="en-wrap en-head-row">
        <MeridianBrand />
        <nav aria-label="Primary navigation" className="en-nav">
          <a href="/#product">Product</a>
          <a href="/#how">Workflow</a>
          <a href="/#pricing">Pricing</a>
          <a href="/#faq">FAQ</a>
        </nav>
        <div className="en-head-actions">
          <Link
            className="en-login"
            href="/workspace"
            prefetch={false}
            aria-label="Private workspace, available by invitation"
          >
            <span>Workspace</span>
            <small>BY INVITATION</small>
          </Link>
          <Link className="en-btn en-btn-sm en-btn-lime" href="/demo" prefetch={false}>
            Explore demo <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="en-footer en-dark">
      <div className="en-wrap">
        <div className="en-foot-grid">
          <div>
            <MeridianBrand />
            <p>Review recorded sales, costs and payout evidence in a file-first commerce workspace.</p>
          </div>
          <div>
            <strong>Explore</strong>
            <a href="/#product">Product</a>
            <a href="/#pricing">Pricing &amp; comparison</a>
            <a href="/#faq">FAQ</a>
          </div>
          <div>
            <strong>Get started</strong>
            <Link prefetch={false} href="/demo">Sample workspace</Link>
            <Link prefetch={false} href="/command-center">Decision desk demo</Link>
            <Link prefetch={false} href="/workspace">Private workspace</Link>
            <Link prefetch={false} href="/data-guide">CSV data guide</Link>
          </div>
          <div>
            <strong>More from Meridian</strong>
            <Link href="/pilot" prefetch={false}>Close pilot <span lang="tr">(Türkçe)</span></Link>
            <Link href="/genel-bakis" prefetch={false}>Growth &amp; planning <span lang="tr">(Türkçe)</span></Link>
          </div>
        </div>
        <div className="en-footer-last">
          <span>© {new Date().getUTCFullYear()} Meridian</span>
          <span>Independent software. Not affiliated with any marketplace or bank.</span>
        </div>
      </div>
    </footer>
  );
}
