"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "../../lib/supabase/client";
import { isSupabaseConfigured } from "../../lib/supabase/env";
import {
  PROFILE_COLUMNS,
  rowToProfile,
  type AccountProfile,
  type ProfileRow,
} from "../../lib/auth/account";

export interface ProfilePatch {
  handle?: string | null;
  displayName?: string | null;
  experienceLevel?: string | null;
  interests?: string[];
  onboardingStep?: number;
  onboardingCompleted?: boolean;
  tourCompleted?: boolean;
  riskAcknowledgedVersion?: string;
  attestations?: Record<string, boolean>;
  mainnetWallet?: string | null;
  mainnetWalletAdapter?: string | null;
  testnetWallet?: string | null;
  testnetWalletAdapter?: string | null;
}

export interface AccountContextValue {
  configured: boolean;
  loading: boolean;
  user: User | null;
  profile: AccountProfile | null;
  profileError: string | null;
  supabase: SupabaseClient | null;
  signOut: () => Promise<void>;
  saveProfile: (patch: ProfilePatch) => Promise<AccountProfile>;
  refreshProfile: () => Promise<void>;
  tourOpen: boolean;
  startTour: () => void;
  finishTour: () => Promise<void>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export function useAccount(): AccountContextValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used inside AccountProvider");
  return ctx;
}

export const ONBOARDING_SKIP_KEY = "proboption_onboarding_skipped_v1";
export const GUEST_TOUR_DONE_KEY = "proboption_tour_done_v1";

function toRow(patch: ProfilePatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.handle !== undefined) out.handle = patch.handle;
  if (patch.displayName !== undefined) out.display_name = patch.displayName;
  if (patch.experienceLevel !== undefined) out.experience_level = patch.experienceLevel;
  if (patch.interests !== undefined) out.interests = patch.interests;
  if (patch.onboardingStep !== undefined) out.onboarding_step = patch.onboardingStep;
  if (patch.onboardingCompleted) out.onboarding_completed_at = new Date().toISOString();
  if (patch.tourCompleted) out.tour_completed_at = new Date().toISOString();
  if (patch.riskAcknowledgedVersion) {
    out.risk_acknowledged_at = new Date().toISOString();
    out.risk_ack_version = patch.riskAcknowledgedVersion;
  }
  if (patch.attestations) out.attestations = { ...patch.attestations, at: new Date().toISOString() };
  if (patch.mainnetWallet !== undefined) out.mainnet_wallet = patch.mainnetWallet;
  if (patch.mainnetWalletAdapter !== undefined) out.mainnet_wallet_adapter = patch.mainnetWalletAdapter;
  if (patch.testnetWallet !== undefined) out.testnet_wallet = patch.testnetWallet;
  if (patch.testnetWalletAdapter !== undefined) out.testnet_wallet_adapter = patch.testnetWalletAdapter;
  return out;
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const configured = isSupabaseConfigured();
  const supabase = useMemo(() => (configured ? createSupabaseBrowserClient() : null), [configured]);

  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [loading, setLoading] = useState(configured);
  const [tourOpen, setTourOpen] = useState(false);
  const loadingProfileFor = useRef<string | null>(null);

  const loadProfile = useCallback(
    async (u: User) => {
      if (!supabase) return;
      loadingProfileFor.current = u.id;
      setProfileError(null);
      const sel = () => supabase.from("profiles").select(PROFILE_COLUMNS).eq("id", u.id).maybeSingle();
      let { data, error } = await sel();
      if (!error && !data) {
        const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
        const insert = await supabase.from("profiles").insert({
          id: u.id,
          display_name: typeof meta.full_name === "string" ? meta.full_name : typeof meta.name === "string" ? meta.name : null,
          avatar_url: typeof meta.avatar_url === "string" ? meta.avatar_url : typeof meta.picture === "string" ? meta.picture : null,
        });
        // 23505 = created concurrently by another tab; just re-read.
        if (insert.error && insert.error.code !== "23505") error = insert.error;
        else ({ data, error } = await sel());
      }
      if (loadingProfileFor.current !== u.id) return;
      if (error || !data) {
        setProfile(null);
        setProfileError(
          error?.code === "PGRST205" || error?.code === "42P01"
            ? "Account database isn't set up yet (run the profiles migration)."
            : (error?.message ?? "Couldn't load your profile."),
        );
        return;
      }
      setProfile(rowToProfile(data as ProfileRow, u.email ?? null));
    },
    [supabase],
  );

  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    // INITIAL_SESSION fires once on subscribe; no separate getSession() needed.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      const u = session?.user ?? null;
      setUser(u);
      if (!u) {
        loadingProfileFor.current = null;
        setProfile(null);
        setProfileError(null);
        setLoading(false);
        return;
      }
      // Defer: never await Supabase calls inside the auth callback (deadlock risk).
      setTimeout(() => {
        void loadProfile(u).finally(() => {
          if (!cancelled) setLoading(false);
        });
      }, 0);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [supabase, loadProfile]);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(user);
  }, [user, loadProfile]);

  const saveProfile = useCallback(
    async (patch: ProfilePatch): Promise<AccountProfile> => {
      if (!supabase || !user) throw new Error("Sign in to save your profile.");
      const { data, error } = await supabase
        .from("profiles")
        .update(toRow(patch))
        .eq("id", user.id)
        .select(PROFILE_COLUMNS)
        .single();
      if (error || !data) {
        if (error?.code === "23505") throw new Error("That handle is already taken.");
        if (error?.code === "23514") {
          if (/wallet/i.test(error.message ?? "")) {
            throw new Error("Enter a valid Solana wallet address.");
          }
          throw new Error("Handle must be 3–24 letters, numbers, or underscores.");
        }
        throw new Error(error?.message ?? "Couldn't save your profile.");
      }
      const next = rowToProfile(data as ProfileRow, user.email ?? null);
      setProfile(next);
      return next;
    },
    [supabase, user],
  );

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    try {
      sessionStorage.removeItem(ONBOARDING_SKIP_KEY);
    } catch {
      /* ignore */
    }
    setUser(null);
    setProfile(null);
    router.replace("/");
    router.refresh();
  }, [supabase, router]);

  const startTour = useCallback(() => setTourOpen(true), []);
  const finishTour = useCallback(async () => {
    setTourOpen(false);
    try {
      localStorage.setItem(GUEST_TOUR_DONE_KEY, "1");
    } catch {
      /* ignore */
    }
    if (profile && !profile.tourCompleted) {
      await saveProfile({ tourCompleted: true }).catch(() => {});
    }
  }, [profile, saveProfile]);

  // After a fresh login the user lands on /home: resume onboarding unless they skipped it this session.
  useEffect(() => {
    if (!profile || profile.onboardingCompleted || pathname !== "/home") return;
    let skipped = false;
    try {
      skipped = sessionStorage.getItem(ONBOARDING_SKIP_KEY) === "1";
    } catch {
      /* ignore */
    }
    if (!skipped) router.replace("/onboarding");
  }, [profile, pathname, router]);

  const value = useMemo<AccountContextValue>(
    () => ({
      configured,
      loading,
      user,
      profile,
      profileError,
      supabase,
      signOut,
      saveProfile,
      refreshProfile,
      tourOpen,
      startTour,
      finishTour,
    }),
    [configured, loading, user, profile, profileError, supabase, signOut, saveProfile, refreshProfile, tourOpen, startTour, finishTour],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}
