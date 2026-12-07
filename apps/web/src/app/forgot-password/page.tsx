import type { Metadata } from "next";
import { ForgotForm } from "./ForgotForm";

export const metadata: Metadata = { title: "Reset your password — ProbOption" };

export default function ForgotPasswordPage() {
  return <ForgotForm />;
}
