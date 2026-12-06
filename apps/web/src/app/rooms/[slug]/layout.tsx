import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getRoomsStore } from "../../../lib/rooms/db";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const store = getRoomsStore();
  const room = await store.getRoomBySlug(slug).catch(() => null);

  const title = room ? `${room.title} — ProbOption Rooms` : "ProbOption Market Room";
  const description =
    room?.description ??
    "Follow live Solana prediction markets, inspect verified on-chain positions, and trade Spot YES/NO, Protected Bets, Options, or Event Perps.";
  const ogImage = `/api/og/room/${encodeURIComponent(slug)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default function RoomSlugLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
