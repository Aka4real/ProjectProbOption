import type { Metadata } from "next";
import { Landing } from "../components/landing/Landing";

export const metadata: Metadata = {
  title: "ProbOption — Options & perpetuals on prediction markets",
  description:
    "Back an outcome, cap what you can lose, and trade options and event perpetuals on live prediction markets on Solana. Non-custodial and 100% backed on-chain.",
  openGraph: {
    title: "ProbOption — Trade the odds. Protect the downside.",
    description: "Protected bets, options and event perpetuals on live prediction markets. Non-custodial on Solana.",
    type: "website",
  },
};

export default function RootPage() {
  return <Landing />;
}
