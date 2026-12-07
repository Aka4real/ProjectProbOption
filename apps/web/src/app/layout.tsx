import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Instrument_Sans, Instrument_Serif } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "../components/shell/AppShell";
import { AccountProvider } from "../features/account/AccountContext";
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
  themeColor: "#0d0d0c",
};

const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('proboption_theme_v1')||'dark';var m=(p==='light'||p==='dark')?p:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');var s=localStorage.getItem('proboption_surface_v1');s=(s==='oled'||s==='graphite')?s:'graphite';var a=localStorage.getItem('proboption_accent_v1');a=(a==='blue'||a==='emerald'||a==='amber'||a==='crimson')?a:'blue';var r=document.documentElement;r.dataset.theme=m;r.dataset.surface=s;r.dataset.accent=a;r.style.colorScheme=m;}catch(e){document.documentElement.dataset.theme='dark';}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      data-surface="graphite"
      data-accent="blue"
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
              <AccountProvider>
                <AppShell>{children}</AppShell>
              </AccountProvider>
            </RoomsAuthProvider>
          </AppProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
