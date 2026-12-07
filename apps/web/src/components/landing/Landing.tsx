"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ChevronDown, ExternalLink } from "lucide-react";
import { BrandMark } from "../brand/BrandMark";
import { Footer } from "../shell/Footer";
import { GaussianContourArt } from "../ui/MarketVisuals";
import { PayoffExplainer } from "./PayoffExplainer";
import { useApp } from "../../features/capabilities/AppContext";
import type { MainnetScorecardView } from "../../features/capabilities/types";
import { GITHUB_REPO_URL, MAINNET_MAX_NOTIONAL_USDC } from "../../lib/constants";
import { formatProbPct } from "../../lib/format";

const NAV = [
  { href: "#products", label: "Product" },
  { href: "#protected", label: "Protected bets" },
  { href: "#backed", label: "Safety" },
  { href: "#faq", label: "FAQ" },
];

const PRODUCTS = [
  {
    kicker: "01 · Rooms",
    title: "Debate the odds with people who are trading them",
    body: "Every market has a room. Post a take, see who is positioned and which side, and follow traders whose calls have held up.",
    href: "/rooms",
    cta: "See the rooms",
  },
  {
    kicker: "02 · Options",
    title: "Protected bets and options on any outcome",
    body: "Buy a YES or NO and cap the downside in the same click — or trade calls and puts priced for outcomes that can only land between 0¢ and 100¢.",
    href: "/trade",
    cta: "Open the trade ticket",
  },
  {
    kicker: "03 · Event perpetuals",
    title: "Leveraged exposure that can't leave bad debt behind",
    body: "Go long or short YES with 1×–5× leverage. Leverage tightens automatically as resolution nears, so a sudden jump to 0¢ or 100¢ can't outrun the vault.",
    href: "/perps",
    cta: "Explore perps",
  },
];

const STEPS = [
  { n: "1", title: "Create a free account", body: "Email, Google, or just a Solana wallet. Takes under a minute." },
  { n: "2", title: "Explore and discuss", body: "Browse live markets, read the rooms, and try the tickets with no wallet at all." },
  { n: "3", title: "Connect a wallet to trade", body: "Needed only when you place an order. Your funds stay in your wallet." },
  { n: "4", title: "Protect or leverage", body: "Pick a strategy, see your maximum loss up front, then confirm." },
];

const FAQ = [
  {
    q: "Do I need a wallet to use ProbOption?",
    a: "No. You can create an account, browse every market, read and join rooms, and follow the tour without a wallet. A Solana wallet is required only to place a trade, and you can connect it any time from the header.",
  },
  {
    q: "Is my money held by ProbOption?",
    a: "No. ProbOption is non-custodial. Orders are signed by your own wallet and settle on Solana. We never hold your keys or your funds.",
  },
  {
    q: "What does “100% backed” mean?",
    a: "The on-chain vault must always hold enough USDC to cover the maximum payout of every open option and perpetual position at once. The program enforces this as an invariant, so winners are paid from reserves that already exist.",
  },
  {
    q: "What can I lose?",
    a: "Everything you put into a position. Protected bets cap the loss at a level you can see before you confirm, while unprotected positions and leveraged perps can lose their whole stake or margin. Nothing here is financial advice.",
  },
  {
    q: "Can I try it without risking real money?",
    a: "Yes. Switch to Testnet and use the built-in Practice Wallet. It works with every ticket and never touches real funds. Mainnet is in beta and each trade is capped at $" + MAINNET_MAX_NOTIONAL_USDC + ".",
  },
  {
    q: "Where is ProbOption available?",
    a: "Prediction markets and derivatives are restricted in some jurisdictions. You confirm during setup that you are of legal age and not in a restricted location. It is your responsibility to follow your local laws.",
  },
];

function useLiveStats() {
  const [scorecard, setScorecard] = useState<MainnetScorecardView | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/metrics", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => alive && j?.mainnetScorecard && setScorecard(j.mainnetScorecard as MainnetScorecardView))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => {
    if (!scorecard) return null;
    const segs = [scorecard.segments.external_organic, scorecard.segments.incentivized];
    return {
      wallets: segs.reduce((a, s) => a + s.uniqueWallets, 0),
      txs: segs.reduce((a, s) => a + s.totalTxs, 0),
      swaps: segs.reduce((a, s) => a + s.realPmAmmSwaps, 0),
    };
  }, [scorecard]);
}

export function Landing() {
  const router = useRouter();
  const { markets, kalshiMarkets, perpMarkets, setSelectedMarketId } = useApp();
  const live = useLiveStats();
  const featured = useMemo(() => {
    const onChain = markets
      .filter((m) => m.spotYes != null)
      .slice(0, 5)
      .map((m) => ({ id: m.id, question: m.question, yes: m.spotYes as number, onChain: true }));
    if (onChain.length > 0) return onChain;
    return kalshiMarkets
      .filter((m) => Number.isFinite(m.spotYes))
      .slice(0, 5)
      .map((m) => ({ id: m.id, question: m.question, yes: m.spotYes, onChain: false }));
  }, [markets, kalshiMarkets]);
  const totalMarkets = markets.length + kalshiMarkets.length;

  return (
    <div>
      <header className="sticky top-0 z-30 border-b border-border/70 bg-canvas/88 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <BrandMark />
          <nav aria-label="Page sections" className="hidden items-center gap-7 md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="text-[13.5px] font-medium text-ink-secondary transition-colors hover:text-ink">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="hidden h-9 items-center rounded-full px-3.5 text-[13.5px] font-semibold text-ink-secondary hover:text-ink sm:inline-flex">
              Log in
            </Link>
            <Link href="/signup" className="btn-electric inline-flex h-9 items-center rounded-full px-4 text-[13.5px] font-semibold">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section className="relative overflow-hidden">
          <GaussianContourArt className="absolute -right-24 -top-24 h-[640px] w-[900px] text-accent opacity-80" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:pb-28 lg:pt-24">
            <div>
              <h1 className="font-serif text-[48px] leading-[1.02] tracking-[-0.025em] text-ink sm:text-[64px]">
                Trade the odds.
                <br />
                Protect the downside.
              </h1>
              <p className="mt-6 max-w-xl text-[17px] leading-8 text-ink-secondary">
                ProbOption brings options and perpetuals to live prediction markets on Solana. Back an outcome, cap what you can lose, and
                know every payout is already sitting in the vault.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <Link href="/signup" className="btn-electric inline-flex h-12 items-center gap-2 rounded-full px-6 text-[15px] font-semibold">
                  Create free account <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/markets" className="inline-flex h-12 items-center rounded-full border border-border-strong bg-surface px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-surface-elevated">
                  Explore live markets
                </Link>
              </div>
              <p className="mt-5 text-[13px] text-ink-muted">No wallet needed to look around. Connect one only when you trade.</p>
            </div>

            <div className="hero-surface rounded-3xl p-5 sm:p-6" aria-label="Live markets">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">Live markets</p>
                <Link href="/markets" className="text-[12.5px] font-semibold text-accent-text hover:underline">View all</Link>
              </div>
              <ul className="mt-4 divide-y divide-border">
                {featured.length === 0
                  ? Array.from({ length: 4 }).map((_, i) => (
                      <li key={i} className="flex items-center justify-between gap-4 py-3.5">
                        <span className="h-4 w-3/5 animate-pulse rounded bg-surface-muted" />
                        <span className="h-4 w-12 animate-pulse rounded bg-surface-muted" />
                      </li>
                    ))
                  : featured.map((m) => (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => {
                            if (m.onChain) {
                              setSelectedMarketId(m.id);
                              router.push("/trade");
                            } else {
                              router.push("/markets");
                            }
                          }}
                          className="group block w-full py-3.5 text-left"
                        >
                          <div className="flex items-start justify-between gap-4">
                            <p className="line-clamp-2 text-[14px] font-medium leading-5 text-ink group-hover:text-accent-text">{m.question}</p>
                            <p className="shrink-0 font-mono text-[15px] font-semibold tabular-nums text-ink">{formatProbPct(m.yes, 0)}</p>
                          </div>
                          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-put-soft" aria-hidden="true">
                            <span className="bg-call" style={{ width: `${Math.min(99, Math.max(1, m.yes * 100))}%` }} />
                          </div>
                        </button>
                      </li>
                    ))}
              </ul>
            </div>
          </div>

          <div className="relative mx-auto max-w-6xl px-5 pb-16">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-4">
              <Stat label="Live markets" value={totalMarkets ? String(totalMarkets) : "—"} />
              <Stat label={perpMarkets.length ? "Perp markets" : "Vault reserves"} value={perpMarkets.length ? String(perpMarkets.length) : "100%"} />
              <Stat label="Max perp leverage" value="5×" />
              <Stat label="Mainnet beta cap" value={`$${MAINNET_MAX_NOTIONAL_USDC}/trade`} />
            </dl>
          </div>
        </section>

        {/* PRODUCTS */}
        <section id="products" className="scroll-mt-20 border-t border-border bg-surface/50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="max-w-2xl font-serif text-[38px] leading-[1.08] tracking-[-0.02em] sm:text-[46px]">One place to discuss, hedge, and size a view</h2>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {PRODUCTS.map((p) => (
                <article key={p.kicker} className="editorial-card editorial-card-interactive flex flex-col rounded-3xl p-6">
                  <p className="font-mono text-[12px] font-semibold text-accent-text">{p.kicker}</p>
                  <h3 className="mt-4 text-[20px] font-semibold leading-snug tracking-[-0.015em]">{p.title}</h3>
                  <p className="mt-3 flex-1 text-[14.5px] leading-7 text-ink-secondary">{p.body}</p>
                  <Link href={p.href} className="mt-6 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink hover:text-accent-text">
                    {p.cta} <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* PROTECTED BET */}
        <section id="protected" className="scroll-mt-20 py-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <h2 className="font-serif text-[38px] leading-[1.08] tracking-[-0.02em] sm:text-[46px]">Be right and keep the upside. Be wrong and know the cost.</h2>
              <p className="mt-5 text-[16px] leading-8 text-ink-secondary">
                A protected bet pairs your YES or NO position with a put at a floor you choose. You pay a small premium upfront; in return your
                worst case is fixed before you confirm. Drag the slider to see how it plays out.
              </p>
              <ul className="mt-6 space-y-2.5 text-[14.5px] text-ink-secondary">
                <li className="flex gap-3"><span className="mt-2.5 h-1 w-3 shrink-0 rounded-full bg-call" />Your maximum loss is shown before you sign.</li>
                <li className="flex gap-3"><span className="mt-2.5 h-1 w-3 shrink-0 rounded-full bg-call" />One click builds both legs in a single transaction.</li>
                <li className="flex gap-3"><span className="mt-2.5 h-1 w-3 shrink-0 rounded-full bg-call" />Sell early to lock in profit while time value remains.</li>
              </ul>
            </div>
            <PayoffExplainer />
          </div>
        </section>

        {/* SAFETY */}
        <section id="backed" className="scroll-mt-20 border-t border-border bg-surface/50 py-20">
          <div className="mx-auto max-w-6xl px-5">
            <div className="grid gap-12 lg:grid-cols-[1fr_1fr]">
              <div>
                <h2 className="font-serif text-[38px] leading-[1.08] tracking-[-0.02em] sm:text-[46px]">Every payout is backed before you trade</h2>
                <p className="mt-5 max-w-lg text-[16px] leading-8 text-ink-secondary">
                  The vault has to hold enough USDC to pay the best case of every open position at the same time. That rule lives in the
                  program, not in a promise, and you can check the reserves yourself.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <Link href="/proof" className="inline-flex h-11 items-center gap-2 rounded-full border border-border-strong bg-surface px-5 text-[14px] font-semibold hover:bg-surface-elevated">
                    See the on-chain proof
                  </Link>
                  <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full px-4 text-[14px] font-semibold text-ink-secondary hover:text-ink">
                    Read the source <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
              <dl className="grid content-start gap-px overflow-hidden rounded-2xl border border-border bg-border">
                {[
                  ["Non-custodial", "Your wallet signs every order. We never hold keys or funds."],
                  ["Reserve invariant", "Vault equity must cover the maximum payout of all open positions."],
                  ["Auto-tightening leverage", "Perp leverage compresses as resolution approaches."],
                  ["Open source", "Programs, pricing math and tests are public on GitHub."],
                ].map(([t, d]) => (
                  <div key={t} className="bg-surface p-5">
                    <dt className="text-[14.5px] font-semibold">{t}</dt>
                    <dd className="mt-1 text-[13.5px] leading-6 text-ink-secondary">{d}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {live && live.txs > 0 ? (
              <dl className="mt-12 grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-border bg-border">
                <Stat label="Mainnet-beta trades" value={live.txs.toLocaleString("en-US")} />
                <Stat label="Unique wallets" value={live.wallets.toLocaleString("en-US")} />
                <Stat label="Real pm-AMM swaps" value={live.swaps.toLocaleString("en-US")} />
              </dl>
            ) : null}
          </div>
        </section>

        {/* HOW IT WORKS */}
        <section className="py-20">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="font-serif text-[38px] leading-[1.08] tracking-[-0.02em] sm:text-[46px]">From sign-up to first trade</h2>
            <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <li key={s.n} className="border-t-2 border-ink pt-5">
                  <p className="font-mono text-[13px] font-semibold text-ink-muted">{s.n}</p>
                  <h3 className="mt-3 text-[17px] font-semibold tracking-[-0.01em]">{s.title}</h3>
                  <p className="mt-2 text-[14px] leading-6 text-ink-secondary">{s.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 border-t border-border bg-surface/50 py-20">
          <div className="mx-auto max-w-3xl px-5">
            <h2 className="font-serif text-[38px] leading-[1.08] tracking-[-0.02em] sm:text-[46px]">Questions, answered</h2>
            <div className="mt-10 divide-y divide-border border-y border-border">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16px] font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 max-w-2xl text-[14.5px] leading-7 text-ink-secondary">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="py-24">
          <div className="mx-auto max-w-3xl px-5 text-center">
            <h2 className="font-serif text-[40px] leading-[1.06] tracking-[-0.02em] sm:text-[52px]">Ready to see what the market thinks?</h2>
            <p className="mx-auto mt-5 max-w-xl text-[16px] leading-8 text-ink-secondary">Create your account in under a minute. Add a wallet whenever you want to trade.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/signup" className="btn-electric inline-flex h-12 items-center gap-2 rounded-full px-7 text-[15px] font-semibold">
                Create free account <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/login" className="inline-flex h-12 items-center rounded-full border border-border-strong bg-surface px-7 text-[15px] font-semibold hover:bg-surface-elevated">
                Log in
              </Link>
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface p-5">
      <dd className="font-mono text-[24px] font-semibold tabular-nums tracking-[-0.02em] text-ink">{value}</dd>
      <dt className="mt-1 text-[12.5px] text-ink-secondary">{label}</dt>
    </div>
  );
}
