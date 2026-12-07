import Link from "next/link";

export function BrandIcon({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="9" fill="#1E1E1C" />
      <rect x="1.8" y="1.8" width="28.4" height="28.4" rx="7.4" fill="none" stroke="#5A554A" strokeWidth="1.2" />
      <path
        d="M8.5 21.5L13.5 14.5L18 18.5L23.5 11.5"
        fill="none"
        stroke="#2F6BFF"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="23.8" cy="10.8" r="2.4" fill="#D8CBB3" />
    </svg>
  );
}

export function BrandMark({ href = "/", className = "" }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={`group inline-flex items-center gap-2.5 text-[17px] font-bold tracking-[-0.03em] text-ink ${className}`}
    >
      <BrandIcon />
      <span>ProbOption</span>
    </Link>
  );
}
