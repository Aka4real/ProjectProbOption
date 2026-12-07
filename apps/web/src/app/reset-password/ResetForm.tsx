"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AuthShell, FormAlert, PasswordField, PrimaryButton } from "../../components/auth/AuthUI";
import { useAccount } from "../../features/account/AccountContext";
import { checkPassword, friendlyAuthError } from "../../lib/auth/account";

export function ResetForm() {
  const router = useRouter();
  const { supabase, user, loading } = useAccount();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !checkPassword(password).ok || mismatch) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(friendlyAuthError(err.message));
    router.replace("/home");
    router.refresh();
  };

  if (!loading && !user) {
    return (
      <AuthShell title="Link expired" subtitle="This reset link is invalid or has expired." footer={<Link href="/forgot-password" className="font-semibold text-accent-text hover:underline">Request a new link</Link>}>
        <FormAlert>Open the most recent reset email on the same device you requested it from.</FormAlert>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="Use something you don't use anywhere else.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <FormAlert>{error}</FormAlert> : null}
        <PasswordField label="New password" value={password} onChange={setPassword} autoComplete="new-password" showRules />
        <PasswordField label="Confirm password" value={confirm} onChange={setConfirm} autoComplete="new-password" error={mismatch ? "Passwords don't match." : null} />
        <PrimaryButton type="submit" loading={busy} disabled={!checkPassword(password).ok || mismatch || !confirm}>Update password</PrimaryButton>
      </form>
    </AuthShell>
  );
}
