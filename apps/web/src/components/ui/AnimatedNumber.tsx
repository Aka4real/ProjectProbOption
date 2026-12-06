"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Smooth rolling numeric display inspired by consumer brokerage micro-interactions.
 * Interpolates value changes over ~260ms with cubic ease-out while strictly respecting
 * `prefers-reduced-motion` and enforcing `tabular-nums` so columns never jitter.
 */
export function AnimatedNumber({
  value,
  format,
  className = "",
  durationMs = 260,
}: {
  value: number | null | undefined;
  format: (n: number) => string;
  className?: string;
  durationMs?: number;
}) {
  const [display, setDisplay] = useState<number | null>(value ?? null);
  const prevRef = useRef<number | null>(value ?? null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (value == null || !Number.isFinite(value)) {
      prevRef.current = null;
      setDisplay(null);
      return;
    }

    const from = prevRef.current;
    if (from == null || Math.abs(value - from) < 1e-6) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      prevRef.current = value;
      setDisplay(value);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (value - from) * eased;
      setDisplay(next);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
        setDisplay(value);
      }
    };

    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    };
  }, [durationMs, value]);

  if (display == null || !Number.isFinite(display)) {
    return <span className={`font-mono tabular-nums ${className}`}>—</span>;
  }

  return <span className={`font-mono tabular-nums ${className}`}>{format(display)}</span>;
}
