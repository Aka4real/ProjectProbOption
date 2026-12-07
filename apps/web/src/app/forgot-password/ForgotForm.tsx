"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { MailCheck } from "lucide-react";
import { AuthShell, FormAlert, NotConfiguredNotice, PrimaryButton, TextField } from "../../components/auth/AuthUI";
import { useAccount } from "../../features/account/AccountContext";
import { useAuthActions } from "../../features/account/useAuthActions";
import { isValidEmail } from "../../lib/auth/account";

export function ForgotForm() {
  const { configured } = useAccount();
  const a = useAuthActions("/home");
  const [email, setEmail] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setErr("Enter a valid email address.");
    setErr(null);
    if (await a.sendPasswordReset(email)) setSent(true);
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we'll send you a link to choose a new password."
      footer={<Link href="/login" className="font-semibold text-accent-text hover:underline">Back to log in</Link>}
    >
      {!configured ? <div className="mb-5"><NotConfiguredNotice /></div> : null}
      {sent ? (
        <div className="editorial-card flex items-start gap-3 rounded-2xl p-4 text-[13.5px] leading-6 text-ink-secondary">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" />
          <p>If an account exists for {email.trim()}, a reset link is on its way. Open it on this device.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {a.error ? <FormAlert>{a.error}</FormAlert> : null}
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={err} placeholder="you@example.com" />
          <PrimaryButton type="submit" loading={a.busy === "reset"} disabled={!configured || !email}>Send reset link</PrimaryButton>
        </form>
      )}
    </AuthShell>
  );
}
