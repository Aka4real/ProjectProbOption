import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { decodeMarketQuestion, marketState, PmAmmWrapper } from "@prob-option/sdk";
import { PublicKey } from "@solana/web3.js";
import { getRoomsStore } from "../../../../../lib/rooms/db";
import { getServerConnection, getServerProgramIds, getServerQuoteMint } from "../../../../../lib/server-signer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const store = getRoomsStore();
  const room = await store.getRoomBySlug(slug);

  const title = room?.title ?? "ProbOption Market Rooms";
  const category = room?.category ?? "Solana Prediction Markets";
  const topic =
    room?.topic ?? "Debate live odds, verify on-chain positions, and trade together on Solana.";
  const clusterBadge = room?.cluster === "mainnet-beta" ? "MAINNET BETA" : "TESTNET SANDBOX";

  let spotYesPct = 50;
  let marketQuestion = topic;
  let verifiedTradesCount = 0;

  if (room) {
    const trades = await store.listVerifiedTrades({
      cluster: room.cluster,
      roomId: room.id,
      limit: 100,
    });
    verifiedTradesCount = trades.length;

    const pda = room.primaryMarketPda || room.pinnedMarketPdas[0];
    if (pda) {
      try {
        const net = room.cluster === "mainnet-beta" ? "mainnet" : "devnet";
        const pm = new PmAmmWrapper(
          getServerConnection(net),
          getServerQuoteMint(net),
          getServerProgramIds(net).pmAmmProgramId,
        );
        const mAcc = await pm.fetchMarket(new PublicKey(pda));
        if (mAcc) {
          const st = marketState(mAcc);
          spotYesPct = Math.round(st.price * 100);
          const q = decodeMarketQuestion(mAcc.name);
          if (q) marketQuestion = q;
        }
      } catch {
        // render cleanly with fallback
      }
    }
  }

  const spotNoPct = 100 - spotYesPct;

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "#151513",
          color: "#F0E8D8",
          fontFamily: "sans-serif",
        }}
      >
        {/* Top Row: Brand & Badges */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "44px",
                height: "44px",
                borderRadius: "12px",
                background: "#2F6BFF",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#FFFFFF",
                fontSize: "24px",
                fontWeight: 800,
              }}
            >
              P
            </div>
            <div style={{ fontSize: "28px", fontWeight: 700, letterSpacing: "-0.02em" }}>
              ProbOption Rooms
            </div>
          </div>

          <div style={{ display: "flex", gap: "12px" }}>
            <div
              style={{
                padding: "8px 18px",
                borderRadius: "999px",
                background: "rgba(47,107,255,0.18)",
                border: "1px solid rgba(47,107,255,0.45)",
                color: "#749EFF",
                fontSize: "18px",
                fontWeight: 700,
              }}
            >
              {category}
            </div>
            <div
              style={{
                padding: "8px 18px",
                borderRadius: "999px",
                background: "#25241F",
                border: "1px solid rgba(216,203,179,0.28)",
                color: "#D8CBB3",
                fontSize: "18px",
                fontWeight: 700,
              }}
            >
              {clusterBadge}
            </div>
          </div>
        </div>

        {/* Center Content */}
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ fontSize: "52px", fontWeight: 800, lineHeight: 1.08, color: "#F0E8D8" }}>
            {title}
          </div>
          <div style={{ fontSize: "28px", lineHeight: 1.3, color: "#D8CBB3" }}>
            {marketQuestion.slice(0, 110)}
          </div>

          {/* Live YES / NO Bar */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              marginTop: "14px",
              padding: "22px 26px",
              borderRadius: "20px",
              background: "#1E1E1C",
              border: "1px solid rgba(216,203,179,0.18)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "24px", fontWeight: 700 }}>
              <span style={{ color: "#22C57E" }}>YES {spotYesPct}%</span>
              <span style={{ color: "#F05258" }}>NO {spotNoPct}%</span>
            </div>
            <div
              style={{
                display: "flex",
                width: "100%",
                height: "18px",
                borderRadius: "999px",
                overflow: "hidden",
                background: "#131311",
              }}
            >
              <div style={{ width: `${spotYesPct}%`, background: "#22C57E", height: "100%" }} />
              <div style={{ width: `${spotNoPct}%`, background: "#F05258", height: "100%" }} />
            </div>
          </div>
        </div>

        {/* Footer Strip */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid rgba(216,203,179,0.16)",
            paddingTop: "20px",
            fontSize: "20px",
            color: "#B8AD98",
          }}
        >
          <div>Spot YES/NO · Protected Bets · 10x Options · Zero-ADL Perps on $PREDICT</div>
          <div style={{ color: "#749EFF", fontWeight: 700 }}>
            {verifiedTradesCount > 0 ? `${verifiedTradesCount} Verified On-Chain Trades` : "Non-Custodial on Solana"}
          </div>
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
