"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import {
  GITHUB_REPO_URL,
  PROB_OPTION_PROGRAM_ID_STR,
  solscanAccountUrl,
} from "../../lib/constants";

/**
 * Global Compliance & Disclosures Footer (Section 5.3 of Master_Design_Specification.md).
 * Padded above Mobile Bottom Tab Bar on < 768px screens.
 */
export function Footer() {
  const { network } = useApp();

  return (
    <footer className="mt-12 border-t border-[#E7E5E0] bg-white/70 pb-24 md:pb-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 text-[12px] leading-5 text-[#57534E] md:flex-row md:items-center md:justify-between md:px-6 lg:px-8">
        <p>
          ProbOption V3.1 Beta · Unaudited smart contracts · $25 max notional per transaction on
          Mainnet · Upgrade authority active during beta.
        </p>
        <div className="flex flex-wrap items-center gap-4 font-medium">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-[#141413]"
          >
            GitHub
            <ExternalLink className="h-3 w-3" />
          </a>
          <Link href="/proof#disclosures" className="hover:text-[#141413]">
            Security &amp; OSS Disclosures
          </Link>
          <a
            href={solscanAccountUrl(PROB_OPTION_PROGRAM_ID_STR, network)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:text-[#141413]"
          >
            Solscan Program
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </footer>
  );
}
