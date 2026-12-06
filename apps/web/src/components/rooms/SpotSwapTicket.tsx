"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AccountLayout, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { useApp } from "../../features/capabilities/AppContext";
import type { MarketView, TxLifecycleState } from "../../features/capabilities/types";
import { PM_AMM_SWAP_FEE_BPS, QUOTE_STALE_MS, solscanTxUrl } from "../../lib/constants";
import { formatCents, formatProbPct, formatUsdc } from "../../lib/format";
import { Badge, NumericInput } from "../ui/Primitives";

export function SpotSwapTicket({
  market,
  onUpgradeToProtected,
  onShareThesis,
  onTradeConfirmed,
}: {
  market: MarketView;
  onUpgradeToProtected?: () => void;
  onShareThesis?: (prefill: { postType: "bull" | "bear"; body: string }) => void;
  onTradeConfirmed?: (signature: string) => void;
}) {
  const {
    network,
    capabilities,
    connection,
    sdk,
    activePubkey,
    balances,
    setWalletModalOpen,
    executeInstructionsDirect,
    pushToast,
  } = useApp();

  const [action, setAction] = useState<"buy" | "sell">("buy");
  const [outcome, setOutcome] = useState<"yes" | "no">("yes");
  const [amountStr, setAmountStr] = useState("10");
  const [marketAccount, setMarketAccount] = useState<MarketAccount | null>(null);
  const [quotedAtMs, setQuotedAtMs] = useState<number>(0);
  const [outcomeBalances, setOutcomeBalances] = useState<{ yes: number; no: number }>({
    yes: 0,
    no: 0,
  });
  const [loadingMarket, setLoadingMarket] = useState(false);
  const [lifecycle, setLifecycle] = useState<TxLifecycleState>({ phase: "idle", label: "" });
  const [lastConfirmed, setLastConfirmed] = useState<{
    signature: string;
    side: "yes" | "no";
    action: "buy" | "sell";
    amountLabel: string;
  } | null>(null);

  const loadLiveMarket = useCallback(async () => {
    setLoadingMarket(true);
    try {
      const mPk = new PublicKey(market.marketPda);
      const mAcc = await sdk.pmAmm.fetchMarket(mPk);
      if (mAcc) {
        setMarketAccount(mAcc);
        setQuotedAtMs(Date.now());
      }
      if (activePubkey && market.yesMint && market.noMint) {
        const yesAta = getAssociatedTokenAddressSync(
          new PublicKey(market.yesMint),
          activePubkey,
          true,
          TOKEN_PROGRAM_ID,
        );
        const noAta = getAssociatedTokenAddressSync(
          new PublicKey(market.noMint),
          activePubkey,
          true,
          TOKEN_PROGRAM_ID,
        );
        const [yesInfo, noInfo] = await connection
          .getMultipleAccountsInfo([yesAta, noAta], "confirmed")
          .catch(() => [null, null]);
        const decode = (info: typeof yesInfo) => {
          if (!info || info.data.length < AccountLayout.span) return 0;
          try {
            return Number(AccountLayout.decode(info.data).amount) / 1_000_000;
          } catch {
            return 0;
          }
        };
        setOutcomeBalances({ yes: decode(yesInfo), no: decode(noInfo) });
      } else {
        setOutcomeBalances({ yes: 0, no: 0 });
      }
    } catch {
      // keep previous market account on transient RPC hiccup
    } finally {
      setLoadingMarket(false);
    }
  }, [activePubkey, connection, market.marketPda, market.noMint, market.yesMint, sdk]);

  useEffect(() => {
    setLastConfirmed(null);
    setLifecycle({ phase: "idle", label: "" });
    void loadLiveMarket();
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void loadLiveMarket();
    }, 12_000);
    return () => clearInterval(id);
  }, [loadLiveMarket]);

  const direction: SwapDirection =
    action === "buy"
      ? outcome === "yes"
        ? "usdcToYes"
        : "usdcToNo"
      : outcome === "yes"
        ? "yesToUsdc"
        : "noToUsdc";

  const amountNum = Number(amountStr);
  const amountRaw = Number.isFinite(amountNum) && amountNum > 0 ? Math.round(amountNum * 1_000_000) : 0;

  const quote = useMemo(() => {
    if (!marketAccount || amountRaw <= 0) return null;
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const st = sdk.pmAmm.getMarketState(marketAccount, nowSec);
      if (st.resolved || st.expired || st.lEff <= 0) return null;
      const q = sdk.pmAmm.quoteSwapLive(marketAccount, direction, amountRaw, nowSec);
      const outUnits = q.out / 1_000_000;
      const feeUsdc = q.fee / 1_000_000;
      const spotProb = outcome === "yes" ? st.price : 1 - st.price;
      const effectivePrice =
        action === "buy"
          ? outUnits > 0
            ? amountNum / outUnits
            : spotProb
          : amountNum > 0
            ? outUnits / amountNum
            : spotProb;
      const maxPayoutUsdc = action === "buy" ? outUnits : outUnits;
      const netProfitIfWins = action === "buy" ? Math.max(0, outUnits - amountNum) : 0;
      const multiplier = action === "buy" && amountNum > 0 ? outUnits / amountNum : 0;
      return {
        outUnits,
        feeUsdc,
        spotProb,
        effectivePrice,
        maxPayoutUsdc,
        netProfitIfWins,
        multiplier,
        rawQuote: q,
      };
    } catch {
      return null;
    }
  }, [action, amountNum, amountRaw, direction, marketAccount, outcome, sdk]);

  const quoteExpired = quotedAtMs > 0 && Date.now() - quotedAtMs > QUOTE_STALE_MS * 2;
  const maxNotional = capabilities.maxNotionalUsdc;

  const validationError = useMemo(() => {
    if (!amountStr) return null;
    if (!Number.isFinite(amountNum) || amountNum <= 0) return "Enter a valid amount.";
    if (action === "buy" && maxNotional != null && amountNum > maxNotional) {
      return `Mainnet Beta limit: max $${maxNotional.toFixed(0)} USDC per trade.`;
    }
    if (action === "buy" && balances && amountNum > balances.usdc + 1e-6) {
      return `Insufficient USDC (available: ${formatUsdc(balances.usdc)}).`;
    }
    if (action === "sell") {
      const held = outcome === "yes" ? outcomeBalances.yes : outcomeBalances.no;
      if (amountNum > held + 1e-6) {
        return `You hold ${held.toFixed(2)} ${outcome.toUpperCase()} shares.`;
      }
    }
    if (market.expired || market.resolved) return "This market is expired or resolved.";
    return null;
  }, [action, amountNum, amountStr, balances, market.expired, market.resolved, maxNotional, outcome, outcomeBalances]);

  const handleSubmit = async () => {
    if (!activePubkey) {
      setWalletModalOpen(true);
      return;
    }
    if (validationError || amountRaw <= 0) return;

    try {
      setLifecycle({ phase: "requesting_quote", label: "Refreshing live $PREDICT quote..." });
      const mPk = new PublicKey(market.marketPda);
      const freshMarket = await sdk.pmAmm.fetchMarket(mPk);
      if (!freshMarket) throw new Error("Market account not found on Solana.");
      setMarketAccount(freshMarket);
      setQuotedAtMs(Date.now());

      const built = await sdk.pmAmm.buildSwapIxs({
        signer: activePubkey,
        marketPda: mPk,
        marketAccount: freshMarket,
        direction,
        amountInRaw: amountRaw,
        slippageBps: 150,
      });

      const txType =
        action === "buy"
          ? outcome === "yes"
            ? "spot_yes"
            : "spot_no"
          : outcome === "yes"
            ? "spot_sell_yes"
            : "spot_sell_no";

      const usdcVolRaw =
        action === "buy" ? String(amountRaw) : String(Math.max(0, Math.round(built.quote.out)));

      const sig = await executeInstructionsDirect({
        label:
          action === "buy"
            ? `Buy ${outcome.toUpperCase()} (${formatUsdc(amountNum)})`
            : `Sell ${amountNum.toFixed(1)} ${outcome.toUpperCase()}`,
        instructions: built.instructions,
        quoteExpiresAtMs: Date.now() + QUOTE_STALE_MS,
        txType,
        isPmAmmSwap: true,
        pmAmmVolumeUsdcRaw: usdcVolRaw,
        pmAmmFeeUsdcRaw: String(built.quote.fee),
        notionalUsdcRaw: usdcVolRaw,
        marketPda: market.marketPda,
        onLifecycle: setLifecycle,
      });

      setLastConfirmed({
        signature: sig,
        side: outcome,
        action,
        amountLabel:
          action === "buy"
            ? `${formatUsdc(amountNum)} → ${((built.quote.out || 0) / 1_000_000).toFixed(2)} ${outcome.toUpperCase()}`
            : `${amountNum.toFixed(2)} ${outcome.toUpperCase()} → ${formatUsdc((built.quote.out || 0) / 1_000_000)}`,
      });
      void loadLiveMarket();
      onTradeConfirmed?.(sig);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/cancel|reject/i.test(msg)) {
        pushToast({ tone: "danger", title: "Spot Swap Failed", description: msg });
      }
    }
  };

  const busy =
    lifecycle.phase === "requesting_quote" ||
    lifecycle.phase === "simulating" ||
    lifecycle.phase === "awaiting_signature" ||
    lifecycle.phase === "confirming";

  const heldSelected = outcome === "yes" ? outcomeBalances.yes : outcomeBalances.no;
  const presets =
    action === "buy"
      ? maxNotional != null
        ? [
            { label: "$5", value: "5" },
            { label: "$10", value: "10" },
            { label: "$25", value: "25" },
          ]
        : [
            { label: "$5", value: "5" },
            { label: "$10", value: "10" },
            { label: "$25", value: "25" },
            { label: "$50", value: "50" },
          ]
      : heldSelected > 0
        ? [
            { label: "25%", value: (heldSelected * 0.25).toFixed(2) },
            { label: "50%", value: (heldSelected * 0.5).toFixed(2) },
            { label: "Max", value: heldSelected.toFixed(2) },
          ]
        : [];

  return (
    <div className="space-y-4">
      {/* Buy / Sell Action Switch */}
      <div className="flex items-center justify-between gap-2">
        <div className="editorial-well inline-flex rounded-lg border border-border p-0.5">
          {(["buy", "sell"] as const).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => {
                setAction(a);
                setAmountStr(a === "buy" ? "10" : heldSelected > 0 ? heldSelected.toFixed(2) : "");
              }}
              className={`min-h-[30px] rounded-md px-3 text-[12px] font-semibold capitalize transition-colors ${
                action === a
                  ? "bg-surface-elevated text-ink shadow-2xs"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {a}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadLiveMarket()}
          disabled={loadingMarket}
          className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-ink-muted hover:text-accent-text"
          title="Refresh live $PREDICT pm-AMM quote"
        >
          <RefreshCw className={`h-3 w-3 ${loadingMarket ? "animate-spin" : ""}`} />
          <span>$PREDICT Live</span>
        </button>
      </div>

      {/* YES / NO Outcome Selector */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          id="spot-side-yes"
          onClick={() => setOutcome("yes")}
          className={`flex min-h-[58px] flex-col items-start justify-between rounded-xl border p-3 text-left transition-all ${
            outcome === "yes"
              ? "border-call bg-call-soft shadow-2xs"
              : "border-border bg-surface-elevated/60 hover:border-border-strong"
          }`}
        >
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-call">
            <TrendingUp className="h-3.5 w-3.5" />
            {action === "buy" ? "Buy YES" : "Sell YES"}
          </span>
          <span className="font-mono text-[16px] font-bold tabular-nums text-ink">
            {market.spotYes != null ? formatCents(market.spotYes, 1) : "--¢"}
          </span>
        </button>

        <button
          type="button"
          id="spot-side-no"
          onClick={() => setOutcome("no")}
          className={`flex min-h-[58px] flex-col items-start justify-between rounded-xl border p-3 text-left transition-all ${
            outcome === "no"
              ? "border-put bg-put-soft shadow-2xs"
              : "border-border bg-surface-elevated/60 hover:border-border-strong"
          }`}
        >
          <span className="inline-flex items-center gap-1 text-[12px] font-bold text-put">
            <TrendingDown className="h-3.5 w-3.5" />
            {action === "buy" ? "Buy NO" : "Sell NO"}
          </span>
          <span className="font-mono text-[16px] font-bold tabular-nums text-ink">
            {market.spotNo != null ? formatCents(market.spotNo, 1) : "--¢"}
          </span>
        </button>
      </div>

      {/* Held Shares Strip */}
      {(outcomeBalances.yes > 0.01 || outcomeBalances.no > 0.01) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/60 px-3 py-2 text-[11.5px]">
          <span className="font-medium text-ink-secondary">Your Live Shares</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            <span className="text-call">{outcomeBalances.yes.toFixed(2)} YES</span>
            <span className="mx-1.5 text-ink-muted">·</span>
            <span className="text-put">{outcomeBalances.no.toFixed(2)} NO</span>
          </span>
        </div>
      )}

      {/* Amount Input */}
      <NumericInput
        id="spot-amount-input"
        label={action === "buy" ? "Amount to Spend" : `Shares to Sell (${outcome.toUpperCase()})`}
        value={amountStr}
        onChange={setAmountStr}
        suffix={action === "buy" ? "USDC" : outcome.toUpperCase()}
        helper={
          action === "buy"
            ? balances
              ? `Bal: ${formatUsdc(balances.usdc)}`
              : undefined
            : `Held: ${heldSelected.toFixed(2)}`
        }
        error={validationError}
        chips={presets}
      />

      {/* Live Quote Summary */}
      {quote ? (
        <div className="space-y-2 rounded-xl border border-border bg-surface-muted/70 p-3 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">
              {action === "buy" ? `Est. ${outcome.toUpperCase()} Shares` : "Est. USDC Received"}
            </span>
            <span className="font-mono text-[14px] font-bold tabular-nums text-ink">
              {action === "buy"
                ? `${quote.outUnits.toFixed(2)} ${outcome.toUpperCase()}`
                : formatUsdc(quote.outUnits)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-ink-secondary">Avg. Execution Price</span>
            <span className="font-mono font-semibold tabular-nums text-ink">
              {formatCents(quote.effectivePrice, 1)} (Spot {formatProbPct(quote.spotProb, 1)})
            </span>
          </div>
          {action === "buy" ? (
            <div className="flex items-center justify-between">
              <span className="text-ink-secondary">Payout if {outcome.toUpperCase()} Wins</span>
              <span className="font-mono font-semibold tabular-nums text-call">
                {formatUsdc(quote.maxPayoutUsdc)} ({quote.multiplier.toFixed(2)}x)
              </span>
            </div>
          ) : null}
          <div className="flex items-center justify-between border-t border-border pt-2 text-[11px] text-ink-muted">
            <span>$PREDICT Pool Fee ({(PM_AMM_SWAP_FEE_BPS / 100).toFixed(1)}%) + Solana Fee</span>
            <span className="font-mono tabular-nums">
              {formatUsdc(quote.feeUsdc)} + ~0.00001 SOL
            </span>
          </div>
        </div>
      ) : null}

      {/* Official Resolution Disclosure (MarketRooms §13) */}
      <p className="rounded-xl border border-border bg-surface-elevated/60 px-3 py-2 text-[11px] leading-4 text-ink-secondary">
        <strong className="text-ink">Resolution:</strong> {market.resolutionSource} ·{" "}
        {market.resolutionAuthorityLabel}. Non-custodial swap via Spark $PREDICT pm-AMM. You can
        lose 100% of the amount committed.
      </p>

      {/* Primary CTA */}
      <button
        type="button"
        id="spot-submit-btn"
        disabled={busy || (!quoteExpired && (Boolean(validationError) || !quote))}
        onClick={() => (quoteExpired ? void loadLiveMarket() : void handleSubmit())}
        className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px] font-bold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
          outcome === "yes"
            ? "bg-call text-white hover:bg-call-hover"
            : "bg-put text-white hover:bg-put-hover"
        }`}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        <span>
          {!activePubkey
            ? "Connect Wallet to Trade"
            : busy
              ? lifecycle.label || "Confirming..."
              : quoteExpired
                ? "Quote Expired — Tap to Refresh"
                : action === "buy"
                  ? `Buy ${outcome.toUpperCase()} for ${formatUsdc(amountNum || 0)}`
                  : `Sell ${amountNum || 0} ${outcome.toUpperCase()}`}
        </span>
      </button>

      {/* 1-Click Protected Bet Upgrade Nudge */}
      {action === "buy" && outcome === "yes" && onUpgradeToProtected && market.series.some((s) => s.side === "put") ? (
        <button
          type="button"
          onClick={onUpgradeToProtected}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-accent-border bg-accent-soft/70 px-3 py-2.5 text-left transition-colors hover:bg-accent-soft"
        >
          <span className="inline-flex items-center gap-2 text-[12px] font-semibold text-accent-text">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            Want a guaranteed floor on this YES bet?
          </span>
          <Badge tone="brand">Add Floor →</Badge>
        </button>
      ) : null}

      {/* Confirmed Receipt + Share Thesis Conversion Loop */}
      {lastConfirmed ? (
        <div className="space-y-2.5 rounded-xl border border-call-border bg-call-soft p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-call">
              <CheckCircle2 className="h-4 w-4" />
              Confirmed On-Chain
            </span>
            <a
              href={solscanTxUrl(lastConfirmed.signature, network)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-accent-text underline"
            >
              Solscan <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <p className="font-mono text-[11.5px] text-ink">{lastConfirmed.amountLabel}</p>
          {onShareThesis ? (
            <button
              type="button"
              onClick={() =>
                onShareThesis({
                  postType: lastConfirmed.side === "yes" ? "bull" : "bear",
                  body: `Just executed ${lastConfirmed.amountLabel} on-chain. Here is my thesis: `,
                })
              }
              className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-surface-elevated px-3 text-[12px] font-semibold text-ink hover:border-accent hover:text-accent-text"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-accent-text" />
              Share Your Thesis to Room
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
