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
            The open derivatives layer for Solana prediction markets. Fully collateralized Calls,
            Puts &amp; Resolution-Aware Event Perps on any{" "}
            <span className="font-mono">$PREDICT</span> outcome, priced in closed form via Bivariate
            Normal (BVN) integration.
          </p>
          <p className="text-[#78716C]">
            V3.1 Beta · Unaudited smart contracts ·{" "}
            <span className="font-mono tabular-nums">$25</span> max notional per transaction on
            Mainnet · Upgrade authority active during beta.
          </p>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78716C]">
            Product
          </p>
          <ul className="space-y-1.5 font-medium">
            <li>
              <Link href="/" className={linkCls}>
                Trade options &amp; protected bets
              </Link>
            </li>
            <li>
              <Link href="/perps" className={linkCls}>
                Trade Event Perps (1x–5x)
              </Link>
            </li>
            <li>
              <Link href="/earn" className={linkCls}>
                Underwrite options &amp; pLP pools
              </Link>
            </li>
            <li>
              <button
                id="footer-list-market"
                type="button"
                onClick={() => openMarketSelector("list")}
                className={linkCls}
              >
                List any $PREDICT market
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#78716C]">
            Verify
          </p>
          <ul className="space-y-1.5 font-medium">
            <li>
              <Link href="/proof" className={linkCls}>
                Solvency proof (Options &amp; Perps)
              </Link>
            </li>
            <li>
              <Link href="/proof#disclosures" className={linkCls}>
                Security &amp; OSS disclosures
              </Link>
            </li>
            <li>
              <a
                href={solscanAccountUrl(PROB_OPTION_PROGRAM_ID_STR, network)}
                target="_blank"
                rel="noreferrer"
                className={linkCls}
              >
                prob_option on Solscan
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
                prob_perps on Solscan
                <ExternalLink className="h-3 w-3" />
              </a>
            </li>
            <li>
              <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className={linkCls}>
                GitHub
                <ExternalLink className="h-3 w-3" />
              </a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
