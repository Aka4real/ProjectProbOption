"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import {
  GITHUB_REPO_URL,
  PROB_OPTION_PROGRAM_ID_STR,
  PROB_PERPS_PROGRAM_ID_STR,
  solscanAccountUrl,
} from "../../lib/constants";

/**
 * Global Compliance & Disclosures Footer (Section 5.3 of Master_Design_Specification.md).
 * Padded above Mobile Bottom Tab Bar on < 768px screens.
 */
export function Footer() {
  const { network, openMarketSelector } = useApp();

  const linkCls = "inline-flex items-center gap-1 transition-colors hover:text-[#141413]";

  return (
    <footer className="mt-16 border-t border-[#E7E5E0] bg-white/70 pb-24 md:pb-8">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 text-[12px] leading-5 text-[#57534E] md:grid-cols-[1.4fr_1fr_1fr] md:px-6 lg:px-8">
        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-[#141413]">ProbOption</p>
          <p className="max-w-md">
            Protected bets, options, and perpetuals on live prediction markets. Every position is
            non-custodial and backed 100% on Solana.
          </p>
          <p className="text-[#78716C]">
            Trading involves risk. Know your maximum loss before confirming any order. Mainnet
            orders are capped at <span className="font-mono tabular-nums">$25</span> per trade.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78716C]">
            Product
          </p>
          <ul className="space-y-1.5 font-medium">
            <li>
              <Link href="/" className={linkCls}>
                Protected bets &amp; options
              </Link>
            </li>
            <li>
              <Link href="/perps" className={linkCls}>
                Perpetuals (up to 5x)
              </Link>
            </li>
            <li>
              <Link href="/earn" className={linkCls}>
                Sell options &amp; liquidity pools
              </Link>
            </li>
            <li>
              <button
                id="footer-list-market"
                type="button"
                onClick={() => openMarketSelector("list")}
                className={linkCls}
              >
                Add a prediction market
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78716C]">
            Transparency
          </p>
          <ul className="space-y-1.5 font-medium">
            <li>
              <Link href="/proof" className={linkCls}>
                Reserves &amp; backing
              </Link>
            </li>
            <li>
              <Link href="/proof#disclosures" className={linkCls}>
                Safety &amp; risk notice
              </Link>
            </li>
            <li>
              <a
                href={solscanAccountUrl(PROB_OPTION_PROGRAM_ID_STR, network)}
                target="_blank"
                rel="noreferrer"
                className={linkCls}
              >
                Options contract on Solscan
                <ExternalLink className="h-3 w-3" />
              </a>
            </li>
            <li>
              <a
                href={solscanAccountUrl(PROB_PERPS_PROGRAM_ID_STR, network)}
                target="_blank"
                rel="noreferrer"
                className={linkCls}
              >
                Perpetuals contract on Solscan
                <ExternalLink className="h-3 w-3" />
              </a>
            </li>
            <li>
              <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className={linkCls}>
                Open Source (GitHub)
                <ExternalLink className="h-3 w-3" />
              </a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
