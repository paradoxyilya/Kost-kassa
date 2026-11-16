import { cn } from "@kassa/ui";

/** Знак — чек с отрывным краем. */
export function Logo({ className, wordmark = true }: { className?: string; wordmark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-ink", className)}>
      <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden className="text-accent-ink">
        <path d="M2 0h18a2 2 0 0 1 2 2v22l-3.67-3-3.66 3L11 21l-3.67 3-3.66-3L0 24V2a2 2 0 0 1 2-2Z" fill="currentColor" />
        <path d="M6 7h10M6 12h6" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      {wordmark && <span className="text-lg font-semibold tracking-tight">Kassa</span>}
    </span>
  );
}
