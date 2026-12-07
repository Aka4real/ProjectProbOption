import Link from "next/link";

export function BrandIcon({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-[var(--shadow-accent)] ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-1/2 w-1/2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 18h6l5-12h5" />
        <circle cx="15" cy="6" r="1.7" fill="#D8CBB3" stroke="none" />
      </svg>
    </span>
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
