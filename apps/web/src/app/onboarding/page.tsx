import type { Metadata } from "next";
import { OnboardingFlow } from "./OnboardingFlow";

export const metadata: Metadata = {
  title: "Set up your account — ProbOption",
  description: "Finish setting up your ProbOption account: profile, risk acknowledgement, optional wallet, and a quick tour.",
};

export default function OnboardingPage() {
  return <OnboardingFlow />;
}
