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
import { isValidEmail } from "../../lib/auth/account";
import { safeNextPath } from "../../lib/auth/safe-redirect";

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const urlError = params.get("error");
  const { configured } = useAccount();
  const a = useAuthActions(next);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [sent, setSent] = useState(false);
  const [emailErr, setEmailErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) return setEmailErr("Enter a valid email address.");
    setEmailErr(null);
    if (mode === "magic") {
      if (await a.sendMagicLink(email)) setSent(true);
    } else {
      await a.signInWithPassword(email, password);
    }
  };

  if (sent) {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a one-time sign-in link to ${email.trim()}.`}>
        <div className="editorial-card flex items-start gap-3 rounded-2xl p-4 text-[13.5px] leading-6 text-ink-secondary">
          <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent-text" />
          <p>Open the link on this device to finish signing in. It expires in an hour. Didn&apos;t get it? Check spam, or try again.</p>
        </div>
        <button type="button" onClick={() => setSent(false)} className="mt-5 text-[13.5px] font-semibold text-accent-text hover:underline">
          Use a different email
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to pick up your positions, rooms, and profile."
      footer={
        <>
          New to ProbOption?{" "}
          <Link href={`/signup${next !== "/home" ? `?next=${encodeURIComponent(next)}` : ""}`} className="font-semibold text-accent-text hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {!configured ? <div className="mb-5"><NotConfiguredNotice /></div> : null}
      {(a.error || urlError) && <div className="mb-5"><FormAlert>{a.error ?? urlError}</FormAlert></div>}

      <div className="space-y-2.5">
        <GoogleButton onClick={() => void a.signInWithGoogle()} loading={a.busy === "google"} />
        <WalletAuthButton onClick={() => void a.signInWithWallet()} loading={a.busy === "wallet"} />
      </div>
      <OrDivider>or with email</OrDivider>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailErr}
          placeholder="you@example.com"
        />
        {mode === "password" ? (
          <PasswordField
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
            right={
              <Link href="/forgot-password" className="text-[12px] font-semibold text-accent-text hover:underline">
                Forgot password?
              </Link>
            }
          />
        ) : null}
        <PrimaryButton type="submit" loading={a.busy === "password" || a.busy === "magic"} disabled={!configured || !email || (mode === "password" && !password)}>
          {mode === "password" ? "Log in" : "Email me a sign-in link"}
        </PrimaryButton>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode((m) => (m === "password" ? "magic" : "password"));
          a.setError(null);
        }}
        className="mt-4 w-full text-center text-[13px] font-semibold text-ink-secondary hover:text-ink"
      >
        {mode === "password" ? "Email me a magic link instead" : "Use a password instead"}
      </button>
    </AuthShell>
  );
}
