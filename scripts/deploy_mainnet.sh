#!/usr/bin/env bash
set -euo pipefail

# ProbOption — 1-Command Solana Mainnet-Beta Deployment & Config Initialization
# Deploys BOTH prob_option (Options) and prob_perps (Event Perpetuals), then initializes
# ProtocolConfig & PerpConfig with locked $25/tx Mainnet Beta risk caps.
#
# Usage:
#   ./scripts/deploy_mainnet.sh [--fee-recipient=<PUBKEY>]
#
# Optional env vars:
#   MAINNET_RPC_URL     (defaults to HELIUS_RPC_URL or https://api.mainnet-beta.solana.com)
#   ANCHOR_WALLET       (defaults to ~/.config/solana/id.json)
#   FEE_RECIPIENT_PUBKEY (defaults to deployer pubkey)

RPC_URL="${MAINNET_RPC_URL:-${HELIUS_RPC_URL:-https://api.mainnet-beta.solana.com}}"
WALLET="${ANCHOR_WALLET:-$HOME/.config/solana/id.json}"
OPT_SO="target/deploy_mainnet/prob_option.so"
OPT_KP="target/deploy/prob_option-keypair.json"
PERP_SO="target/deploy/prob_perps.so"
PERP_KP="target/deploy/prob_perps-keypair.json"

echo "================================================================="
echo "ProbOption Mainnet-Beta CLI Deployer (Options + Event Perpetuals)"
echo "================================================================="
echo "RPC URL : $RPC_URL"
echo "Wallet  : $WALLET ($(solana address -k "$WALLET"))"

if [ ! -f "$OPT_SO" ]; then
  echo "Building prob_option Mainnet SBF binary (--features mainnet)..."
  cargo build-sbf --manifest-path programs/prob_option/Cargo.toml --features mainnet --sbf-out-dir target/deploy_mainnet
fi

if [ ! -f "$PERP_SO" ]; then
  echo "Building prob_perps SBF binary..."
  cargo build-sbf --manifest-path programs/prob_perps/Cargo.toml --sbf-out-dir target/deploy
fi

BAL_SOL=$(solana balance -k "$WALLET" --url "$RPC_URL" | awk '{print $1}')
echo "Balance : ${BAL_SOL} SOL (recommended >= 3.85 SOL for both programs + priority fees)"

echo ""
echo "[1/3] Deploying prob_option -> $(solana address -k "$OPT_KP")..."
solana program deploy "$OPT_SO" \
  --program-id "$OPT_KP" \
  --keypair "$WALLET" \
  --url "$RPC_URL" \
  --commitment confirmed \
  --with-compute-unit-price 25000 \
  --use-rpc

echo ""
echo "[2/3] Deploying prob_perps -> $(solana address -k "$PERP_KP")..."
solana program deploy "$PERP_SO" \
  --program-id "$PERP_KP" \
  --keypair "$WALLET" \
  --url "$RPC_URL" \
  --commitment confirmed \
  --with-compute-unit-price 25000 \
  --use-rpc

echo ""
echo "[3/3] Initializing ProtocolConfig & PerpConfig ($25 Mainnet Beta caps)..."
npx tsx --import ./packages/services/src/pm-amm-node-hook.mjs scripts/init_mainnet.ts --execute "$@"
