"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useApp } from "../capabilities/AppContext";
import type { UserProfileRecord } from "../../lib/rooms/types";

export interface RoomsAuthContextValue {
  sessionUser: UserProfileRecord | null;
  authLoading: boolean;
  signingIn: boolean;
  isSessionSyncedWithWallet: boolean;
  isTelegramWebApp: boolean;
  signInWithSolana: () => Promise<UserProfileRecord>;
  signOut: () => Promise<void>;
  updateProfile: (params: { handle?: string | null; bio?: string | null }) => Promise<UserProfileRecord>;
  refreshSession: () => Promise<void>;
}

const RoomsAuthContext = createContext<RoomsAuthContextValue | null>(null);

export function useRoomsAuth(): RoomsAuthContextValue {
  const ctx = useContext(RoomsAuthContext);
  if (!ctx) throw new Error("useRoomsAuth must be used inside RoomsAuthProvider");
  return ctx;
}

export function RoomsAuthProvider({ children }: { children: ReactNode }) {
  const {
    network,
    activePubkey,
    activeWalletKind,
    signAuthMessage,
    setWalletModalOpen,
    pushToast,
  } = useApp();

  const [sessionUser, setSessionUser] = useState<UserProfileRecord | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [isTelegramWebApp, setIsTelegramWebApp] = useState(false);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) {
        setSessionUser(null);
        return;
      }
      const data = (await res.json()) as { authenticated: boolean; user: UserProfileRecord | null };
      setSessionUser(data.authenticated ? data.user : null);
    } catch {
      setSessionUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Detect Telegram WebApp container or ?tg=1 deep-link and gracefully expand viewport
  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      Telegram?: {
        WebApp?: {
          ready?: () => void;
          expand?: () => void;
          initData?: string;
        };
      };
    };
    const tg = win.Telegram?.WebApp;
    const params = new URLSearchParams(window.location.search);
    if (tg?.initData || params.get("tg") === "1") {
      setIsTelegramWebApp(true);
      try {
        tg?.ready?.();
        tg?.expand?.();
      } catch {
        // ignore
      }
    }
  }, []);

  const signInWithSolana = useCallback(async (): Promise<UserProfileRecord> => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      throw new Error("Connect a Solana wallet or activate the Practice Wallet first.");
    }
    setSigningIn(true);
    try {
      const cluster = network === "mainnet" ? "mainnet-beta" : "devnet";
      const walletPubkey = activePubkey.toBase58();

      const nonceRes = await fetch("/api/auth/nonce", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ walletPubkey, cluster }),
      });
      const nonceData = (await nonceRes.json()) as {
        nonce?: string;
        message?: string;
        error?: string;
      };
      if (!nonceRes.ok || !nonceData.nonce || !nonceData.message) {
        throw new Error(nonceData.error ?? "Failed to create sign-in challenge");
      }

      const signature = await signAuthMessage(nonceData.message);

      const verifyRes = await fetch("/api/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          walletPubkey,
          cluster,
          nonce: nonceData.nonce,
          message: nonceData.message,
          signature,
          isSandbox: activeWalletKind === "burner",
        }),
      });
      const verifyData = (await verifyRes.json()) as {
        authenticated?: boolean;
        user?: UserProfileRecord;
        error?: string;
      };
      if (!verifyRes.ok || !verifyData.user) {
        throw new Error(verifyData.error ?? "Wallet verification failed");
      }

      setSessionUser(verifyData.user);
      pushToast({
        tone: "brand",
        title: "Wallet Verified",
        description:
          activeWalletKind === "burner"
            ? "Signed in with Practice Wallet (Testnet Sandbox)."
            : "Gasless Solana wallet verification complete.",
      });
      return verifyData.user;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast({ tone: "warning", title: "Sign-In Cancelled", description: msg });
      throw err;
    } finally {
      setSigningIn(false);
    }
  }, [activePubkey, activeWalletKind, network, pushToast, setWalletModalOpen, signAuthMessage]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setSessionUser(null);
  }, []);

  const updateProfile = useCallback(
    async (params: { handle?: string | null; bio?: string | null }): Promise<UserProfileRecord> => {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = (await res.json()) as { user?: UserProfileRecord; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "Failed to update profile");
      }
      setSessionUser(data.user);
      pushToast({ tone: "brand", title: "Profile Updated" });
      return data.user;
    },
    [pushToast],
  );

  const isSessionSyncedWithWallet = Boolean(
    sessionUser && activePubkey && sessionUser.walletPubkey === activePubkey.toBase58(),
  );

  return (
    <RoomsAuthContext.Provider
      value={{
        sessionUser,
        authLoading,
        signingIn,
        isSessionSyncedWithWallet,
        isTelegramWebApp,
        signInWithSolana,
        signOut,
        updateProfile,
        refreshSession,
      }}
    >
      {children}
    </RoomsAuthContext.Provider>
  );
}
