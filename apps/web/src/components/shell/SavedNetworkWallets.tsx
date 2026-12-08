"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2, Pencil, Trash2 } from "lucide-react";
import { useAccount } from "../../features/account/AccountContext";
import { useApp } from "../../features/capabilities/AppContext";
import { normalizeSolanaAddress } from "../../lib/auth/account";
import type { NetworkMode } from "../../lib/constants";
import { truncatePubkey } from "../../lib/format";
import { Badge } from "../ui/Primitives";

function NetworkWalletRow({
  targetNetwork,
  label,
  savedAddress,
  savedAdapter,
  otherLabel,
  otherAddress,
  otherAdapter,
  isCurrentNetwork,
  isPaused,
  onSave,
  onResume,
}: {
  targetNetwork: NetworkMode;
  label: string;
  savedAddress: string | null;
  savedAdapter: string | null;
  otherLabel: string;
  otherAddress: string | null;
  otherAdapter: string | null;
  isCurrentNetwork: boolean;
  isPaused: boolean;
  onSave: (addr: string | null, adapter?: string | null) => Promise<void>;
  onResume: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  const showForm = !savedAddress || editing;

  const commitSave = async (raw: string, adapterOverride?: string | null) => {
    setErr(null);
    const normalized = normalizeSolanaAddress(raw);
    if (!normalized) {
      setErr("Enter a valid Solana wallet address.");
      return;
    }
    setBusy(true);
    try {
      await onSave(normalized, adapterOverride);
      setEditing(false);
      setDraft("");
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 2000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save wallet address.");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setErr(null);
    setBusy(true);
    try {
      await onSave(null, null);
      setEditing(false);
      setDraft("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not remove wallet.");
    } finally {
      setBusy(false);
    }
  };

  const adapterTag =
    savedAdapter === "burner"
      ? "Practice"
      : savedAdapter
        ? savedAdapter
        : "Saved address";

  return (
    <div
      className={`rounded-xl border p-3 ${
        isCurrentNetwork ? "border-accent-border bg-surface-elevated/70" : "border-border bg-surface/80"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              targetNetwork === "mainnet" ? "bg-call" : "bg-accent"
            }`}
          />
          <span className="text-[12.5px] font-semibold text-ink">{label}</span>
          {isCurrentNetwork ? <Badge tone="brand">Active</Badge> : null}
        </div>
        {justSaved ? (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-call">
            <Check className="h-3 w-3" /> Saved
          </span>
        ) : null}
      </div>

      {!showForm && savedAddress ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-mono text-[12.5px] font-medium tabular-nums text-ink">
              {truncatePubkey(savedAddress, 6)}
            </p>
            <p className="text-[11px] text-ink-muted">{adapterTag}</p>
          </div>
          <div className="flex items-center gap-1.5">
            {isCurrentNetwork && isPaused ? (
              <button
                type="button"
                onClick={onResume}
                className="inline-flex h-8 items-center rounded-lg border border-accent-border bg-accent-soft px-2.5 text-[11.5px] font-semibold text-accent-text hover:bg-accent hover:text-white"
              >
                Use
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(savedAddress);
                setErr(null);
                setEditing(true);
              }}
              aria-label={`Edit ${label} wallet address`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11.5px] font-medium text-ink-secondary hover:border-border-strong hover:text-ink"
            >
              <Pencil className="h-3 w-3" />
              Edit
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleClear()}
              aria-label={`Remove ${label} wallet address`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-surface px-2 text-[11.5px] font-medium text-ink-muted hover:border-put-border hover:text-put"
            >
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (err) setErr(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void commitSave(draft);
                }
              }}
              placeholder={`Paste ${label} Solana address`}
              aria-label={`${label} wallet address`}
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="editorial-well h-9 min-w-0 flex-1 rounded-lg border border-border px-2.5 font-mono text-[12px] text-ink placeholder:font-sans placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !draft.trim()}
              onClick={() => void commitSave(draft)}
              className="btn-electric inline-flex h-9 shrink-0 items-center justify-center rounded-lg px-3 text-[12px] font-semibold disabled:opacity-45"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
            </button>
            {editing && savedAddress ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setEditing(false);
                  setDraft("");
                  setErr(null);
                }}
                className="inline-flex h-9 shrink-0 items-center rounded-lg border border-border px-2.5 text-[12px] font-medium text-ink-secondary hover:text-ink"
              >
                Cancel
              </button>
            ) : null}
          </div>

          {otherAddress && (!savedAddress || otherAddress !== savedAddress) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void commitSave(
                  otherAddress,
                  targetNetwork === "mainnet" && otherAdapter === "burner" ? null : otherAdapter,
                )
              }
              className="text-[11.5px] font-semibold text-accent-text hover:underline disabled:opacity-50"
            >
              Use same as {otherLabel} ({truncatePubkey(otherAddress, 4)})
            </button>
          ) : null}

          {err ? <p className="text-[11.5px] text-put">{err}</p> : null}
        </div>
      )}
    </div>
  );
}

export function SavedNetworkWallets({
  onCloseSheet,
  showSignInHint = false,
}: {
  onCloseSheet?: () => void;
  showSignInHint?: boolean;
}) {
  const { configured, loading, user, profile } = useAccount();
  const {
    network,
    isNetworkWalletPaused,
    saveNetworkWallet,
    resumeSavedWallet,
    pushToast,
  } = useApp();

  if (!configured || loading) return null;

  if (!user) {
    if (!showSignInHint) return null;
    return (
      <div className="rounded-xl border border-border bg-surface-muted/60 px-3.5 py-2.5 text-[12px] text-ink-secondary">
        <Link
          href="/login"
          onClick={onCloseSheet}
          className="font-semibold text-accent-text hover:underline"
        >
          Log in or sign up
        </Link>{" "}
        to save your Mainnet and Testnet wallet addresses across devices.
      </div>
    );
  }

  const mainnetAddress = profile?.mainnetWallet ?? null;
  const testnetAddress = profile?.testnetWallet ?? null;

  return (
    <div className="space-y-2.5 rounded-2xl border border-border bg-surface-muted/70 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[0.04em] text-ink-muted">
            Saved Account Wallets
          </p>
          <p className="mt-0.5 text-[11.5px] text-ink-secondary">
            Synced to your account across network switches and devices.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <NetworkWalletRow
          targetNetwork="mainnet"
          label="Mainnet"
          savedAddress={mainnetAddress}
          savedAdapter={profile?.mainnetWalletAdapter ?? null}
          otherLabel="Testnet"
          otherAddress={testnetAddress}
          otherAdapter={profile?.testnetWalletAdapter ?? null}
          isCurrentNetwork={network === "mainnet"}
          isPaused={network === "mainnet" && isNetworkWalletPaused}
          onSave={async (addr, adapter) => {
            await saveNetworkWallet("mainnet", addr, adapter);
            pushToast({
              tone: addr ? "brand" : "info",
              title: addr ? "Mainnet Wallet Saved" : "Mainnet Wallet Removed",
              description: addr
                ? `${truncatePubkey(addr, 5)} saved to your account.`
                : "Cleared Mainnet wallet address from your account.",
            });
          }}
          onResume={() => resumeSavedWallet("mainnet")}
        />

        <NetworkWalletRow
          targetNetwork="devnet"
          label="Testnet"
          savedAddress={testnetAddress}
          savedAdapter={profile?.testnetWalletAdapter ?? null}
          otherLabel="Mainnet"
          otherAddress={mainnetAddress}
          otherAdapter={profile?.mainnetWalletAdapter ?? null}
          isCurrentNetwork={network === "devnet"}
          isPaused={network === "devnet" && isNetworkWalletPaused}
          onSave={async (addr, adapter) => {
            await saveNetworkWallet("devnet", addr, adapter);
            pushToast({
              tone: addr ? "brand" : "info",
              title: addr ? "Testnet Wallet Saved" : "Testnet Wallet Removed",
              description: addr
                ? `${truncatePubkey(addr, 5)} saved to your account.`
                : "Cleared Testnet wallet address from your account.",
            });
          }}
          onResume={() => resumeSavedWallet("devnet")}
        />
      </div>
    </div>
  );
}
