import { NextResponse, type NextRequest } from "next/server";
import { getRoomsStore } from "../../../../lib/rooms/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface TelegramUpdate {
  message?: {
    chat?: { id?: number };
    text?: string;
  };
}

/**
 * Lightweight Telegram Bot Webhook (`POST /api/telegram/webhook`).
 * Supports `/start [slug]` and `/room [slug]` to launch ProbOption Market Rooms via
 * shareable deep-links or Telegram Mini App buttons (never executes trades or holds keys).
 */
export async function POST(req: NextRequest) {
  const secretHeader = req.headers.get("x-telegram-bot-api-secret-token");
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret && secretHeader !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized webhook" }, { status: 401 });
  }

  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const appOrigin = (
    process.env.NEXT_PUBLIC_APP_URL ||
    `https://${req.headers.get("host") || "project-prob-option.vercel.app"}`
  ).replace(/\/+$/, "");

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ error: "Invalid Telegram update payload" }, { status: 400 });
  }

  const chatId = update.message?.chat?.id;
  const text = (update.message?.text ?? "").trim();
  if (!chatId || !text) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const parts = text.split(/\s+/);
  const cmd = (parts[0] ?? "").toLowerCase();
  const arg = parts[1]?.trim() ?? "";

  if (!cmd.startsWith("/start") && !cmd.startsWith("/room") && !cmd.startsWith("/rooms")) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  const store = getRoomsStore();
  const rooms = await store.listRooms("devnet");
  const targetRoom = arg ? rooms.find((r) => r.slug === arg) : rooms[0];
  const targetUrl = targetRoom
    ? `${appOrigin}/rooms/${encodeURIComponent(targetRoom.slug)}?tg=1`
    : `${appOrigin}/rooms?tg=1`;

  const replyText = targetRoom
    ? `ProbOption Room: ${targetRoom.title}\n${targetRoom.topic}\n\nDebate odds, inspect verified on-chain positions, and trade Spot YES/NO, Protected Bets, 10x Options, or Event Perps on Solana.`
    : "Explore ProbOption Market Rooms — debate live prediction markets and execute non-custodial trades on Solana.";

  const inlineKeyboard = [
    [{ text: targetRoom ? `Open ${targetRoom.title}` : "Open Market Rooms", url: targetUrl }],
    [{ text: "Browse All Rooms", url: `${appOrigin}/rooms?tg=1` }],
  ];

  if (botToken) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: replyText,
        reply_markup: { inline_keyboard: inlineKeyboard },
      }),
    }).catch(() => {});
  }

  return NextResponse.json({
    ok: true,
    sent: Boolean(botToken),
    targetUrl,
  });
}
