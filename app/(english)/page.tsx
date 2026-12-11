import type { CSSProperties } from "react";
import Link from "next/link";
import {
  ArrowDown, ArrowRight, ArrowUpRight, Banknote, ChartNoAxesCombined, Check, ChevronDown,
  CircleDollarSign, ClipboardList, FileCheck2, FileSpreadsheet, Layers3, LockKeyhole,
  Radar, ScanLine, ShieldCheck, Store, Waypoints,
} from "lucide-react";
import { ResultChart } from "@/components/customer/chart";
import { SiteFooter, SiteHeader } from "@/components/marketing/chrome";
import { batchEnglish, enMoney } from "@/lib/customer";
import { demoCustomerBoard } from "@/lib/customer-demo";
import { pilotOffer } from "@/lib/pilot-offer";
import "./marketing.css";

const board = demoCustomerBoard();
const payout = board.batches[0];
const pilotFee = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(pilotOffer.priceCents / 100);
const costCoverage = board.totals.costed + board.totals.missing > 0
  ? board.totals.costed / (board.totals.costed + board.totals.missing) * 100
  : 0;
const steps = [
  {
    title: "Bring a small, known dataset",
    icon: FileSpreadsheet,
    body: "Start with prepared CSVs in TRY. Exact headers identify the file type—marketplace exports are never guessed or silently mapped.",
  },
  {
    title: "Review before anything is saved",
    icon: FileCheck2,
    body: "Validate structure, linked records and duplicates first. Nothing enters the ledger until a person applies the reviewed import.",
  },
  {
    title: "Keep the close explainable",
    icon: ScanLine,
    body: "Read the same saved version again. Each open difference keeps its source, evidence gap and next check in view.",
  },
];
const offers = [
  {
    name: "Demo", flag: "OPEN · SELF-GUIDED", price: "Free", qualifier: "No account required",
    text: "Explore the reporting rules with a clearly labeled synthetic ledger.",
    items: ["Interactive profit and payout report", "Decision desk with sample data", "Synthetic CSV lab and downloads"],
    href: "/demo", cta: "Explore the demo",
  },
  {
    name: "Private workspace", flag: "INVITE ONLY", price: "By invitation", qualifier: "No public subscription price",
    text: "Begin with an empty ledger and work only with approved files on an approved deployment.",
    items: ["Validated CSV imports in TRY", "Payout, price and cash reviews", "Saved follow-ups and versioned reports"],
    href: "/workspace", cta: "Workspace details",
  },
  {
    name: "Close pilot", flag: "SCOPED · ONE-TIME", price: `₺${pilotFee}`, qualifier: "+ VAT · proposed one-time scope",
    text: "A guided close for one Trendyol store and three selected payouts.",
    items: ["Expected, statement and bank kept separate", "Evidence-linked handoff and open items", `${pilotOffer.deliveryDays}-day target after data acceptance`],
    href: "/pilot", cta: "Review the pilot scope",
  },
];
const compare = [
  ["Data source", "Synthetic or local test files", "Your approved CSVs", "One scoped seller dataset"],
  ["Saved records", "No", "Private workspace", "Only by agreed scope"],
  ["Payout review", "Interactive sample", "Saved by ledger version", "Scoped review and handoff"],
  ["Access", "Open demo", "Invitation on an approved deployment", "Written agreement before data intake"],
];
const faq = [
  {
    q: "Can I try MERIDIAN without an account?",
    a: <>Yes. <Link className="en-inline" href="/demo" prefetch={false}>Open the demo</Link> for synthetic sales and payouts. Change the report filters, download a sample report or validate made-up CSVs in the browser. The test lab does not save or send those files.</>,
  },
  {
    q: "Can I use my own numbers?",
    a: <>Only when private access is enabled on an approved deployment. Start with an empty ledger, validate a CSV, then decide whether to save it. The public demo is separate; never upload business records to an unapproved preview.</>,
  },
  {
    q: "Does MERIDIAN connect to my marketplace or bank?",
    a: <>Not in this release. The workspace accepts prepared files for Trendyol, Hepsiburada and a web store in TRY. It does not log in to a marketplace, move money or infer a bank deposit from a platform’s paid status.</>,
  },
  {
    q: "What if a cost or bank record is missing?",
    a: <>Missing evidence stays visible as missing. It is not converted to zero, and a recorded zero is not treated as missing. A recorded result is not a final profit figure when the inputs are incomplete.</>,
  },
  {
    q: "What happens when I upload a file again?",
    a: <>Validation checks duplicates and conflicting IDs before anything is applied. Exact repeats are skipped; existing events are not silently overwritten. New records create a ledger version you can select again for review.</>,
  },
  {
    q: "What does the close pilot include?",
    a: <>The current proposal is ₺{pilotFee} plus VAT, once, for one Trendyol store and three payouts. It is not a subscription. Scope, safe intake and acceptance are agreed first; there is no online checkout or payment in the app.</>,
  },
  {
    q: "Is MERIDIAN accounting or audit software?",
    a: <>No. It is a workbench for reviewing records you provide. It does not file taxes, verify bank ownership, certify source completeness or guarantee a recovery.</>,
  },
];

function MarketPreview() {
  return (
    <article className="mk-preview mk-reveal" aria-labelledby="preview-heading">
      <div className="mk-preview-top">
        <div className="mk-preview-app">
          <span className="mk-preview-icon"><ChartNoAxesCombined size={17} aria-hidden="true" /></span>
          <div><p className="mk-preview-overline">MERIDIAN · SAMPLE CLOSE</p><h2 id="preview-heading">Payout review</h2></div>
        </div>
        <span className="mk-sample-tag"><span className="en-dot" /> SYNTHETIC</span>
      </div>
      <div className="mk-preview-batch">
        <div><span className="mk-preview-label-small">TRENDYOL · TRY</span><h3>{payout.id}</h3></div>
        <span className={`mk-preview-status mk-status-${payout.status}`}>{batchEnglish[payout.status]}</span>
      </div>
      <dl className="mk-preview-stages">
        <div><dt>Expected</dt><dd>{enMoney(payout.expected)}</dd><small>Linked source records</small></div>
        <div><dt>Statement</dt><dd>{enMoney(payout.posted)}</dd><small>Platform-reported</small></div>
        <div><dt>Bank observed</dt><dd>{enMoney(payout.bank)}</dd><small>Independent record</small></div>
      </dl>
      <div className="mk-preview-deltas">
        <div><span>Statement − expected</span><strong>{enMoney(payout.platformDelta)}</strong></div>
        <div><span>Bank − statement</span><strong>{enMoney(payout.bankDelta)}</strong></div>
      </div>
      <div className="mk-preview-chart-head"><span>Recorded result</span><span>TRY · {board.days} days</span></div>
      <ResultChart data={board.chart} name="hero" compact />
      <div className="mk-preview-foot">
        <span><span className="mk-cost-dot" /> {board.totals.missing} sales lines without cost evidence</span>
        <Link href="/demo" prefetch={false}>Open sample <ArrowUpRight size={13} aria-hidden="true" /></Link>
      </div>
    </article>
  );
}

export default function MarketingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <section className="mk-hero en-dark" aria-labelledby="hero-title">
          <img
            className="mk-hero-art"
            src="/marketing/meridian-orbit.webp"
            width="1942"
            height="809"
            alt=""
            fetchPriority="high"
            decoding="async"
          />
          <div className="en-wrap mk-hero-grid">
            <div className="mk-hero-copy">
              <p className="mk-hero-eyebrow"><span className="mk-eyebrow-icon"><Waypoints size={14} aria-hidden="true" /></span> MARKETPLACE FINANCE, MADE CLEAR</p>
              <h1 id="hero-title">Know what<br />you <em>keep.</em></h1>
              <p className="mk-hero-lede">Trace recorded sales, costs and payout differences—then see the evidence still missing. One close you can explain, built from the records you already have.</p>
              <div className="mk-actions">
                <Link className="en-btn en-btn-lime" href="/demo" prefetch={false}>Explore the demo <ArrowRight size={17} aria-hidden="true" /></Link>
                <Link className="en-btn en-btn-invert" href="/pilot" prefetch={false}>See the pilot scope <ArrowUpRight size={16} aria-hidden="true" /></Link>
              </div>
              <ul className="mk-hero-proof" aria-label="Demo and access notes">
                <li><ShieldCheck size={15} aria-hidden="true" /> Synthetic demo · no sign-in</li>
                <li><LockKeyhole size={15} aria-hidden="true" /> No marketplace or bank login</li>
              </ul>
            </div>
            <MarketPreview />
          </div>
          <div className="en-wrap mk-source-row">
            <div className="mk-source-intro"><span className="en-kicker en-light-kicker">PREPARED CSV WORKFLOWS</span><span>File-first. No guessed mappings.</span></div>
            <ul aria-label="Prepared CSV channels">
              <li><span className="mk-channel-mark mk-ty">T</span>Trendyol</li>
              <li><span className="mk-channel-mark mk-hb">h</span>Hepsiburada</li>
              <li><Store size={17} aria-hidden="true" /> Web store</li>
            </ul>
            <a href="#product" aria-label="Explore the product below"><ArrowDown size={17} aria-hidden="true" /></a>
          </div>
        </section>

        <section className="mk-section en-wrap" id="product" aria-labelledby="product-title">
          <div className="mk-section-intro mk-reveal">
            <div><p className="en-kicker">01 / THE WORKSPACE</p><h2 id="product-title">A sales number<br />isn’t a close.</h2></div>
            <p>See what remains after recorded costs, why a payout differs and what is still unknown—without blending one source into another.</p>
          </div>
          <div className="mk-feature-grid">
            <article className="mk-feature mk-reveal">
              <span className="mk-feature-topline"><span className="mk-feature-icon"><ChartNoAxesCombined size={20} aria-hidden="true" /></span><span>01</span></span>
              <h3>Read recorded profit</h3>
              <p>Bring discounts, refunds, fees and product costs into a posting-period result. Break it down by SKU and channel.</p>
              <div className="mk-feature-visual mk-feature-result"><div><span>Sales after refunds</span><strong>{enMoney(board.totals.net)}</strong></div><div><span>Recorded result</span><strong>{enMoney(board.totals.result)}</strong></div></div>
            </article>
            <article className="mk-feature mk-reveal">
              <span className="mk-feature-topline"><span className="mk-feature-icon"><CircleDollarSign size={20} aria-hidden="true" /></span><span>02</span></span>
              <h3>Reconcile the payout</h3>
              <p>Compare expected cash, the platform statement and independent bank observations as separate evidence.</p>
              <div className="mk-feature-visual mk-feature-payout"><div><span>Expected</span><strong>{enMoney(payout.expected)}</strong></div><div><span>Statement</span><strong>{enMoney(payout.posted)}</strong></div><div><span>Bank</span><strong>{enMoney(payout.bank)}</strong></div></div>
            </article>
            <article className="mk-feature mk-reveal">
              <span className="mk-feature-topline"><span className="mk-feature-icon"><Layers3 size={20} aria-hidden="true" /></span><span>03</span></span>
              <h3>Keep the evidence</h3>
              <p>See missing cost coverage separately from recorded zero. Reopen the same version when later records change the close.</p>
              <div className="mk-feature-visual mk-feature-cost"><div className="mk-cost-head"><span>Product cost coverage</span><span>{board.totals.costed}/{board.totals.costed + board.totals.missing}</span></div><div className="mk-meter" aria-hidden="true" style={{ "--coverage": `${costCoverage}%` } as CSSProperties} /><div className="mk-cost-foot"><span>{board.totals.costed} lines costed</span><span>{board.totals.missing} still open</span></div></div>
            </article>
          </div>
          <p className="mk-feature-note"><ShieldCheck size={15} aria-hidden="true" /> Every example above is calculated from the synthetic demo ledger. <Link className="en-inline" href="/demo" prefetch={false}>Inspect the sample close.</Link></p>
        </section>

        <section className="mk-evidence-section en-dark" aria-labelledby="evidence-title">
          <div className="en-wrap mk-evidence-inner">
            <div className="mk-evidence-copy mk-reveal">
              <p className="en-kicker en-light-kicker">02 / THE RECONCILIATION MODEL</p>
              <h2 id="evidence-title">Three sources.<br /><em>One explainable close.</em></h2>
              <p>A platform statement is not a bank deposit. An expected allocation is not proof of receipt. MERIDIAN keeps each record in its own lane.</p>
              <Link className="en-text-link" href="/demo" prefetch={false}>Explore the sample close <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            <article className="mk-evidence-board mk-reveal" aria-label="Synthetic payout comparison">
              <p className="mk-evidence-board-head"><span>{payout.id}</span><span className="mk-sample-tag"><span className="en-dot" /> SYNTHETIC</span></p>
              <div className="mk-evidence-row">
                <span className="mk-evidence-index">01</span><div><small>EXPECTED</small><strong>{enMoney(payout.expected)}</strong><span>Linked source records</span></div><FileSpreadsheet size={18} aria-hidden="true" />
              </div>
              <div className="mk-evidence-row">
                <span className="mk-evidence-index">02</span><div><small>PLATFORM STATEMENT</small><strong>{enMoney(payout.posted)}</strong><span>Reported by the marketplace</span></div><FileCheck2 size={18} aria-hidden="true" />
              </div>
              <div className="mk-evidence-row">
                <span className="mk-evidence-index">03</span><div><small>BANK OBSERVATION</small><strong>{enMoney(payout.bank)}</strong><span>Independent record</span></div><Banknote size={18} aria-hidden="true" />
              </div>
              <div className="mk-evidence-footer"><span>Statement − expected</span><strong>{enMoney(payout.platformDelta)}</strong><span>Bank − statement</span><strong>{enMoney(payout.bankDelta)}</strong></div>
              <p className="mk-evidence-note"><LockKeyhole size={14} aria-hidden="true" /> Agreement is a comparison—not proof the source set is complete.</p>
            </article>
          </div>
        </section>

        <section className="mk-signature" aria-labelledby="decision-preview-title">
          <div className="en-wrap mk-signature-inner">
            <div className="mk-signature-copy mk-reveal">
              <p className="en-kicker">03 / THE DECISION DESK</p>
              <h2 id="decision-preview-title">Move from numbers to decisions.</h2>
              <p>Explain a payout difference, test cash timing and keep the next evidence check attached to the work.</p>
              <Link className="en-btn en-btn-green" href="/command-center" prefetch={false}>Try the decision desk <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
            <ul className="mk-signature-list mk-reveal">
              <li><Radar size={19} aria-hidden="true" /><div><strong>Money Recovery</strong><span>Trace differences to orders and source records.</span></div><ArrowUpRight size={15} aria-hidden="true" /></li>
              <li><ShieldCheck size={19} aria-hidden="true" /><div><strong>Profit Guard</strong><span>Check contribution and price thresholds before a change.</span></div><ArrowUpRight size={15} aria-hidden="true" /></li>
              <li><ChartNoAxesCombined size={19} aria-hidden="true" /><div><strong>Cash Runway</strong><span>Model late receipts against a chosen buffer.</span></div><ArrowUpRight size={15} aria-hidden="true" /></li>
              <li><ClipboardList size={19} aria-hidden="true" /><div><strong>Daily Command</strong><span>Keep evidence-linked follow-ups visible.</span></div><ArrowUpRight size={15} aria-hidden="true" /></li>
            </ul>
          </div>
        </section>

        <section className="mk-workflow" id="how" aria-labelledby="how-title">
          <div className="en-wrap mk-section">
            <div className="mk-section-intro mk-reveal">
              <div><p className="en-kicker">04 / THE WORKFLOW</p><h2 id="how-title">From file to follow-up.</h2></div>
              <p>Start with a small set of records you can verify. No marketplace login or bank credentials required.</p>
            </div>
            <ol className="mk-steps">
              {steps.map(({ title, icon: Icon, body }, index) => (
                <li className="mk-reveal" key={title}><div className="mk-step-top"><span>0{index + 1}</span><Icon size={21} aria-hidden="true" /></div><h3>{title}</h3><p>{body}</p></li>
              ))}
            </ol>
            <div className="mk-actions mk-workflow-actions">
              <Link href="/close-assistant" prefetch={false} className="en-btn en-btn-green">Try Close Assistant <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link href="/data-guide" prefetch={false} className="en-btn en-btn-plain">Formats and templates <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        </section>

        <section className="mk-section en-wrap" id="pricing" aria-labelledby="pricing-title">
          <div className="mk-section-intro mk-reveal">
            <div><p className="en-kicker">05 / PRICING &amp; ACCESS</p><h2 id="pricing-title">Choose a clear starting point.</h2></div>
            <p>Explore without an account, work with approved files by invitation, or review the scope for a guided close.</p>
          </div>
          <div className="mk-pricing-grid">
            {offers.map((offer, index) => (
              <article className={`mk-plan mk-reveal${index === 1 ? " mk-plan-primary en-dark" : ""}`} key={offer.name}>
                <p className="mk-plan-flag"><span className="en-dot" /> {offer.flag}</p>
                <h3>{offer.name}</h3>
                <p className="mk-plan-price">{offer.price}</p>
                <p className="mk-plan-qualifier">{offer.qualifier}</p>
                <p className="mk-plan-copy">{offer.text}</p>
                <ul>{offer.items.map((item) => <li key={item}><Check size={15} aria-hidden="true" /> {item}</li>)}</ul>
                <Link href={offer.href} prefetch={false} className={`en-btn ${index === 1 ? "en-btn-lime" : "en-btn-plain"}`}>
                  {offer.cta}<ArrowUpRight size={15} aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
          <p className="mk-pricing-note"><LockKeyhole size={15} aria-hidden="true" /> No online checkout. The pilot is a proposal; private access requires a separately approved deployment.</p>
          <details className="mk-compare mk-reveal">
            <summary>Compare access and scope <ChevronDown size={18} aria-hidden="true" /></summary>
            <table><caption className="en-sr">Comparison of demo, private workspace and close pilot</caption><thead><tr><th scope="col">Included</th>{offers.map(({ name }) => <th scope="col" key={name}>{name}</th>)}</tr></thead><tbody>{compare.map(([heading, ...items]) => <tr key={heading}><th scope="row">{heading}</th>{items.map((item, index) => <td key={index}>{item}</td>)}</tr>)}</tbody></table>
          </details>
        </section>

        <section className="mk-faq" id="faq" aria-labelledby="faq-title">
          <div className="en-wrap mk-section mk-faq-grid">
            <div className="mk-faq-intro-block mk-reveal"><p className="en-kicker">06 / FAQ</p><h2 id="faq-title">Good questions.</h2><p className="mk-faq-intro">What is available today, what needs approval and where MERIDIAN stops.</p><Link className="en-text-link" href="/data-guide" prefetch={false}>Read the data guide <ArrowUpRight size={16} aria-hidden="true" /></Link></div>
            <div className="mk-questions">{faq.map(({ q, a }) => <details className="mk-reveal" key={q}><summary>{q}<span className="mk-plus" aria-hidden="true" /></summary><p>{a}</p></details>)}</div>
          </div>
        </section>

        <section className="mk-last en-dark" aria-labelledby="last-title">
          <div className="en-wrap mk-last-grid">
            <div className="mk-last-copy mk-reveal"><p className="en-kicker en-light-kicker">READY WHEN YOU ARE</p><h2 id="last-title">Bring the numbers<br />into focus.</h2></div>
            <div className="mk-last-action mk-reveal"><p>Open the synthetic demo for a quick look. A private workspace is available only by invitation on an approved deployment.</p><div className="mk-actions"><Link className="en-btn en-btn-lime" href="/demo" prefetch={false}>Explore the demo <ArrowRight size={16} aria-hidden="true" /></Link><Link className="en-btn en-btn-invert" href="/workspace" prefetch={false}>Private workspace <ArrowUpRight size={16} aria-hidden="true" /></Link></div></div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
