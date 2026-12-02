import type { ReactNode } from "react";
import { cn } from "./cn";

// клавиша, подсказка горячей клавиши
export function Kbd({ children, className, onAccent, desktopOnly }: { children: ReactNode; className?: string; onAccent?: boolean; desktopOnly?: boolean }) {
  return (
    <kbd
      className={cn(
        "h-5 min-w-5 items-center justify-center rounded-sm px-1 font-mono text-xs font-medium",
        desktopOnly ? "hidden lg:inline-flex" : "inline-flex",
        onAccent ? "bg-accent-hover text-on-accent" : "border border-line-strong bg-surface text-ink-3",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("block animate-pulse rounded-sm bg-sunken", className)} />;
}

// заглушка для карточки в модалке, пока грузится: три цифры сверху и строки списка
export function DetailSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="grid grid-cols-3 gap-4 border-y border-line py-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-6 w-24 max-w-full" />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

// пустое состояние: что тут будет и что сделать
export function EmptyState({ icon, title, children, action, className }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-3 py-12", className)}>
      {icon && <span className="text-ink-3">{icon}</span>}
      <div className="max-w-[44ch]">
        <p className="text-md font-semibold text-ink">{title}</p>
        {children && <p className="mt-1 text-base text-ink-2">{children}</p>}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
}

// переключатель на 2-4 варианта
export function Segmented<T extends string>({ value, onChange, options, size = "md", block, className }: { value: T; onChange: (v: T) => void; options: SegmentedOption<T>[]; size?: "md" | "lg"; block?: boolean; className?: string }) {
  return (
    <div role="tablist" className={cn("inline-flex rounded-md border border-line-strong bg-sunken p-0.5", block && "flex w-full", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-sm px-3 font-medium whitespace-nowrap transition-colors duration-150",
              size === "md" ? "h-8 text-sm" : "h-11 text-base",
              block && "flex-1",
              active ? "bg-surface text-ink ring-1 ring-line-strong" : "text-ink-2 hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface TabItem<T extends string> {
  value: T;
  label: string;
  count?: number;
}

// вкладки раздела, подчёркиванием
export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: TabItem<T>[]; className?: string }) {
  return (
    <div role="tablist" className={cn("no-scrollbar flex gap-6 overflow-x-auto border-b border-line", className)}>
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "-mb-px inline-flex h-11 items-center gap-2 border-b-2 text-base font-medium whitespace-nowrap transition-colors duration-150",
              active ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
            {t.count !== undefined && <span className="tnum text-sm font-normal text-ink-3">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

// показатель: подпись, большое число, изменение
export function Stat({ label, value, delta, deltaTone = "neutral", hint, className }: { label: string; value: ReactNode; delta?: string; deltaTone?: "ok" | "bad" | "neutral"; hint?: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <span className="text-sm text-ink-2">{label}</span>
      <span className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{value}</span>
      {(delta || hint) && (
        <span className="flex items-baseline gap-2 text-sm">
          {delta && <span className={cn("tnum font-medium", deltaTone === "ok" && "text-ok", deltaTone === "bad" && "text-bad", deltaTone === "neutral" && "text-ink-2")}>{delta}</span>}
          {hint && <span className="text-ink-3">{hint}</span>}
        </span>
      )}
    </div>
  );
}
