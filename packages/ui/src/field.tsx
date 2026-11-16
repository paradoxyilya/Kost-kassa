import type { InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "./cn";

const control =
  "h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-ink-3 " +
  "transition-colors duration-150 hover:border-ink-3 focus:border-accent-ink focus:outline-none focus:ring-2 focus:ring-accent-soft " +
  "disabled:bg-sunken disabled:text-ink-3 disabled:hover:border-line-strong";

export interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

/** Подпись + поле + подсказка или ошибка. Ошибка заменяет подсказку. */
export function Field({ label, hint, error, optional, children, className }: FieldProps) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="flex items-baseline justify-between text-sm font-medium text-ink">
        {label}
        {optional && <span className="font-normal text-ink-3">необязательно</span>}
      </span>
      {children}
      {error ? <span className="text-sm text-bad">{error}</span> : hint ? <span className="text-sm text-ink-3">{hint}</span> : null}
    </label>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  numeric?: boolean;
}

export function Input({ invalid, numeric, className, ...rest }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(control, numeric && "num text-right", invalid && "border-bad hover:border-bad focus:border-bad focus:ring-bad-soft", className)}
      {...rest}
    />
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export function Select({ invalid, className, children, ...rest }: SelectProps) {
  return (
    <span className={cn("relative block", className)}>
      <select className={cn(control, "appearance-none pr-9", invalid && "border-bad")} {...rest}>
        {children}
      </select>
      <ChevronDown size={16} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-3" />
    </span>
  );
}

export interface SearchInputProps extends InputHTMLAttributes<HTMLInputElement> {
  trailing?: ReactNode;
  big?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function SearchInput({ trailing, big, className, ref, ...rest }: SearchInputProps) {
  return (
    <span className={cn("relative block", className)}>
      <Search size={big ? 20 : 16} className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-3", big ? "left-4" : "left-3")} />
      <input ref={ref} type="search" className={cn(control, big ? "h-12 pl-12 text-md" : "pl-9", trailing && "pr-16")} {...rest} />
      {trailing && <span className="absolute top-1/2 right-3 -translate-y-1/2">{trailing}</span>}
    </span>
  );
}
