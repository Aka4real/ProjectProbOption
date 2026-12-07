"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { MailCheck } from "lucide-react";
import {
  AuthShell,
  FormAlert,
  GoogleButton,
  NotConfiguredNotice,
  OrDivider,
  PasswordField,
  PrimaryButton,
  TextField,
  WalletAuthButton,
} from "../../components/auth/AuthUI";
import { useAccount } from "../../features/account/AccountContext";
import { useAuthActions } from "../../features/account/useAuthActions";
import { checkPassword, isValidEmail } from "../../lib/auth/account";
import { safeNextPath } from "../../lib/auth/safe-redirect";

export function SignupForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const { configured, supabase } = useAccount();
  const a = useAuthActions("/onboarding");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailErr, setEmailErr] = useState<string | null>(null);
  const [confirmSent, setConfirmSent] = useState(false);
  const [resent, setResent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setEmailErr("Enter a valid email address.");
    setEmailErr(null);
    if (!checkPassword(password).ok) return;
    const result = await a.signUp(email, password);
    if (result === "confirm") setConfirmSent(true);
  };

  const resend = async () => {
    if (!supabase) return;
    await supabase.auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding` },
    });
    setResent(true);
  };

  if (confirmSent) {
    return (
      <AuthShell title="Confirm your email" subtitle={`We sent a verification link to ${email.trim()}.`}>
        <div className="editorial-card flex items-start gap-3 rounded-2xl p-4 text-[13.5px] leading-6 text-ink-secondary">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" />
          <p>Click the link to activate your account — we&apos;ll take you straight to setup. Check your spam folder if it doesn&apos;t arrive in a minute.</p>
        </div>
        <div className="mt-5 flex items-center gap-4 text-[13.5px] font-semibold">
          <button type="button" onClick={() => void resend()} disabled={resent} className="text-accent-text hover:underline disabled:text-ink-muted disabled:no-underline">
            {resent ? "Link re-sent" : "Resend link"}
          </button>
          <Link href="/login" className="text-ink-secondary hover:text-ink">Back to log in</Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Free to join. Browse every market now — you only need a wallet when you're ready to trade."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/login${next !== "/home" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-text hover:underline">
            Log in
          </Link>
        </>
      }
    >
      {!configured ? <div className="mb-5"><NotConfiguredNotice /></div> : null}
      {a.error ? <div className="mb-5"><FormAlert>{a.error}</FormAlert></div> : null}

      <div className="space-y-2.5">
        <GoogleButton onClick={() => void a.signInWithGoogle()} loading={a.busy === "google"} />
        <WalletAuthButton onClick={() => void a.signInWithWallet()} loading={a.busy === "wallet"} label="Sign up with Solana wallet" />
      </div>
      <OrDivider>or with email</OrDivider>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={emailErr} placeholder="you@example.com" />
        <PasswordField value={password} onChange={setPassword} autoComplete="new-password" showRules />
        <PrimaryButton type="submit" loading={a.busy === "password"} disabled={!configured || !email || !checkPassword(password).ok}>
          Create account
        </PrimaryButton>
      </form>

      <p className="mt-5 text-center text-[11.5px] leading-5 text-ink-muted">
        By continuing you confirm you&apos;ve read the risk disclosures. You&apos;ll be asked to accept them in the next step.
      </p>
    </AuthShell>
  );
}
