"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useAccount } from "../../features/account/AccountContext";

interface TourStep {
  title: string;
  body: string;
  /** First visible match wins (desktop selector first, then mobile fallback). null = centered card. */
  targets: string[] | null;
}

const STEPS: TourStep[] = [
  {
    title: "Welcome to ProbOption",
    body: "A 60-second look at where everything lives. You can replay this anytime from the Tools menu.",
    targets: null,
  },
  {
    title: "Markets",
    body: "Browse live prediction markets across crypto, macro, tech and sports. Open one to see odds, history and its Market Room.",
    targets: ['[data-tour="nav-markets"]', "#mobile-nav-markets"],
  },
  {
    title: "Trade",
    body: "Spot YES/NO, Protected Bets, options and event perpetuals. Every order shows your maximum loss before you confirm.",
    targets: ['[data-tour="nav-trade"]', "#mobile-nav-trade"],
  },
  {
    title: "Rooms & tools",
    body: "Debate odds with other traders in Market Rooms. On mobile, Rooms, Earn and settings live in the Tools menu.",
    targets: ['[data-tour="nav-rooms"]', "#mobile-nav-tools"],
  },
  {
    title: "Vault & positions",
    body: "Track open positions, take profit early, exercise, and settle — all in one place.",
    targets: ['[data-tour="nav-vault"]', "#mobile-nav-vault"],
  },
  {
    title: "Connect a wallet to trade",
    body: "Browsing is open to everyone, but placing a trade needs a Solana wallet. Your funds always stay in your own wallet. Use Testnet with the Practice Wallet to try everything risk-free.",
    targets: ['[data-tour="wallet"]', '[data-tour="wallet-mobile"]'],
  },
];

function findVisible(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
}

const CARD_W = 340;
const PAD = 6;

export function AppTour() {
  const { tourOpen, finishTour } = useAccount();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  const nextRef = useRef<HTMLButtonElement>(null);

  const step = STEPS[index];
  const last = index === STEPS.length - 1;

  const measure = useCallback(() => {
    setVp({ w: window.innerWidth, h: window.innerHeight });
    const el = step.targets ? findVisible(step.targets) : null;
    setRect(el ? el.getBoundingClientRect() : null);
  }, [step]);

  useLayoutEffect(() => {
    if (!tourOpen) return;
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [tourOpen, measure]);

  useEffect(() => {
    if (tourOpen) setIndex(0);
  }, [tourOpen]);

  useEffect(() => {
    if (!tourOpen) return;
    nextRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void finishTour();
      if (e.key === "ArrowRight" || e.key === "Enter") {
        if (document.activeElement?.tagName !== "BUTTON") advance();
      }
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourOpen, index]);

  function advance() {
    if (last) void finishTour();
    else setIndex((i) => i + 1);
  }

  if (!tourOpen) return null;

  const cardW = Math.min(CARD_W, vp.w - 24);
  let cardStyle: React.CSSProperties;
  if (rect) {
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), vp.w - cardW - 12);
    const below = vp.h - rect.bottom > 230;
    cardStyle = below
      ? { left, top: rect.bottom + PAD + 12, width: cardW }
      : { left, bottom: vp.h - rect.top + PAD + 12, width: cardW };
  } else {
    cardStyle = { left: "50%", top: "50%", width: cardW, transform: "translate(-50%, -50%)" };
  }

  return (
    <div className="fixed inset-0 z-[80]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-2xl ring-2 ring-accent transition-all duration-200"
          style={{
            left: rect.left - PAD,
            top: rect.top - PAD,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px var(--color-overlay)",
          }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-overlay" />
      )}
      {/* Click-catcher so the page underneath is inert while touring */}
      <div className="fixed inset-0" onClick={() => undefined} />

      <div className="fixed rounded-2xl border border-border-strong bg-surface-elevated p-5 shadow-[var(--shadow-sheet)]" style={cardStyle}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
            {index + 1} of {STEPS.length}
          </p>
          <button type="button" onClick={() => void finishTour()} aria-label="Close tour" className="-mr-1 -mt-1 flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-1.5 text-[17px] font-semibold tracking-[-0.01em] text-ink">{step.title}</h2>
        <p className="mt-1.5 text-[13.5px] leading-6 text-ink-secondary">{step.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <div className="flex gap-1.5" aria-hidden="true">
            {STEPS.map((_, i) => (
              <span key={i} className={`h-1.5 rounded-full transition-all ${i === index ? "w-4 bg-accent" : "w-1.5 bg-surface-muted"}`} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            {index > 0 ? (
              <button type="button" onClick={() => setIndex((i) => i - 1)} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-ink-secondary hover:text-ink">Back</button>
            ) : (
              <button type="button" onClick={() => void finishTour()} className="h-9 rounded-xl px-3 text-[13px] font-semibold text-ink-secondary hover:text-ink">Skip</button>
            )}
            <button ref={nextRef} type="button" onClick={advance} className="btn-electric h-9 rounded-xl px-4 text-[13px] font-semibold">
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
