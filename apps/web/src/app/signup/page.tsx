import type { Metadata } from "next";
import { Suspense } from "react";
import { SignupForm } from "./SignupForm";

export const metadata: Metadata = {
  title: "Create your account — ProbOption",
  description: "Create a free ProbOption account. Browse live prediction markets now; connect a wallet when you're ready to trade.",
};

export default function SignupPage() {
  return (
    <Suspense>
      <SignupForm />
    </Suspense>
  );
}
