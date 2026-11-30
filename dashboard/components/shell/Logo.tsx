import { cn } from "@/lib/utils";

/**
 * The Sohail-HQ mark: a roof (home and family) over three rising bars (career and investments),
 * on a mint tile.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-8 shrink-0", className)}>
      <rect width="32" height="32" rx="9" fill="var(--brand)" />
      <path
        d="M7 14.5 16 7l9 7.5"
        fill="none"
        stroke="var(--on-accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="9.5" y="19" width="3.4" height="6" rx="1" fill="var(--on-accent)" />
      <rect x="14.3" y="16.5" width="3.4" height="8.5" rx="1" fill="var(--on-accent)" />
      <rect x="19.1" y="14" width="3.4" height="11" rx="1" fill="var(--on-accent)" />
    </svg>
  );
}

/** The mark with the Sohail-HQ wordmark beside it. */
export function Logo({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-display font-bold tracking-tight", className)}>
      <LogoMark className={markClassName} />
      <span>
        Sohail<span className="text-accent-text">-</span>HQ
      </span>
    </span>
  );
}
