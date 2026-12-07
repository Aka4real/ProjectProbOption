"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "./AccountContext";
import { useApp } from "../capabilities/AppContext";
import { useRoomsAuth } from "../rooms/RoomsAuthContext";
import { friendlyAuthError } from "../../lib/auth/account";

import { AUTH_NEXT_COOKIE } from "../../lib/auth/safe-redirect";

function callbackBaseUrl(): string {
  return `${window.location.origin}/auth/callback`;
}

function callbackUrl(next: string): string {
  return `${callbackBaseUrl()}?next=${encodeURIComponent(next)}`;
}

function rememberNextCookie(next: string): void {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${AUTH_NEXT_COOKIE}=${encodeURIComponent(next)}; Path=/; Max-Age=600; SameSite=Lax${secure}`;
}

/** Thin wrappers over Supabase Auth that normalise errors for the forms. */
export function useAuthActions(next: string) {
  const router = useRouter();
  const { supabase } = useAccount();
  const { activePubkey, setWalletModalOpen } = useApp();
  const { signInWithSolana } = useRoomsAuth();
  const [busy, setBusy] = useState<null | "password" | "magic" | "google" | "wallet" | "reset">(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(kind: NonNullable<typeof busy>, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(kind);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(friendlyAuthError(e instanceof Error ? e.message : String(e)));
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const signInWithPassword = (email: string, password: string) =>
    run("password", async () => {
      if (!supabase) throw new Error("Accounts are not configured.");
      const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (err) throw err;
      router.replace(next);
      router.refresh();
      return true;
    });

  /** Returns "session" if signed in immediately, "confirm" if email confirmation is required. */
  const signUp = (email: string, password: string) =>
    run("password", async () => {
      if (!supabase) throw new Error("Accounts are not configured.");
      const { data, error: err } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: callbackUrl("/onboarding") },
      });
      if (err) throw err;
      // Supabase returns an obfuscated user with no identities when the email is already registered.
      if (data.user && data.user.identities && data.user.identities.length === 0) {
        throw new Error("User already registered");
      }
      if (data.session) {
        router.replace("/onboarding");
        router.refresh();
        return "session" as const;
      }
      return "confirm" as const;
    });

  const sendMagicLink = (email: string) =>
    run("magic", async () => {
      if (!supabase) throw new Error("Accounts are not configured.");
      const { error: err } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: { emailRedirectTo: callbackUrl(next), shouldCreateUser: true },
      });
      if (err) throw err;
      return true;
    });

  const signInWithGoogle = () =>
    run("google", async () => {
      if (!supabase) throw new Error("Accounts are not configured.");
      // Keep redirectTo query-free so exact `/auth/callback` entries in Supabase URL Configuration match too.
      rememberNextCookie(next);
      const { error: err } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callbackBaseUrl() },
      });
      if (err) throw err;
      return true;
    });

  const sendPasswordReset = (email: string) =>
    run("reset", async () => {
      if (!supabase) throw new Error("Accounts are not configured.");
      const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: callbackUrl("/reset-password"),
      });
      if (err) throw err;
      return true;
    });

  /** Wallet-only account: connect a wallet, then verify a gasless SIWS signature. */
  const signInWithWallet = () =>
    run("wallet", async () => {
      if (!activePubkey) {
        setWalletModalOpen(true);
        throw new Error("Connect a Solana wallet first, then choose “Continue with Solana wallet” again.");
      }
      await signInWithSolana();
      router.replace(next);
      return true;
    });

  return { busy, error, setError, signInWithPassword, signUp, sendMagicLink, signInWithGoogle, sendPasswordReset, signInWithWallet };
}
