import type { Metadata } from "next";
import { ResetForm } from "./ResetForm";

export const metadata: Metadata = { title: "Choose a new password — ProbOption" };

export default function ResetPasswordPage() {
  return <ResetForm />;
}
