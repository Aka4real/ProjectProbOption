import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Instrument_Sans, Instrument_Serif } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "../components/shell/AppShell";
import { AppProvider } from "../features/capabilities/AppContext";
import { RoomsAuthProvider } from "../features/rooms/RoomsAuthContext";
import { ThemeProvider } from "../features/theme/ThemeContext";
import "./globals.css";

const instrumentSans = Instrument_Sans({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: ["400"],
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-ibm-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    (process.env.NEXT_PUBLIC_APP_URL || "https://project-prob-option.vercel.app").replace(/\/+$/, ""),
  ),
  title: "ProbOption — Prediction Rooms, Options & Perpetuals",
  description:
    "Debate live odds in community Market Rooms and trade Spot YES/NO, Protected Bets, 10x Options, and Event Perpetuals on Solana with 100% backed on-chain payouts.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#151513",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('proboption_theme_v1');var m=(t==='light'||t==='dark')?t:'dark';document.documentElement.dataset.theme=m;document.documentElement.style.colorScheme=m;}catch(e){document.documentElement.dataset.theme='dark';}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${instrumentSans.variable} ${instrumentSerif.variable} ${ibmPlexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-canvas font-sans text-ink antialiased">
        <ThemeProvider>
          <AppProvider>
            <RoomsAuthProvider>
              <AppShell>{children}</AppShell>
            </RoomsAuthProvider>
          </AppProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
