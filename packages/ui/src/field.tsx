import type { InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "./cn";
import { uiText } from "./locale";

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
    // min-w-0 и перенос «необязательно»: в узкой колонке (два поля в ряд на телефоне) подпись не вылезает за край.
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-sm font-medium text-ink">
        {label}
        {optional && <span className="font-normal text-ink-3">{uiText("optional")}</span>}
      </span>
      {children}
      {error ? <span className="text-sm text-bad">{error}</span> : hint ? <span className="text-sm text-ink-3">{hint}</span> : null}
    </label>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  numeric?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ invalid, numeric, className, ref, ...rest }: InputProps) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cn(control, numeric && "num text-right", invalid && "border-bad hover:border-bad focus:border-bad focus:ring-bad-soft", className)}
      {...rest}
    />
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
  ref?: Ref<HTMLSelectElement>;
}

export function Select({ invalid, className, children, ref, ...rest }: SelectProps) {
  return (
    <span className={cn("relative block", className)}>
      <select ref={ref} className={cn(control, "appearance-none pr-9", invalid && "border-bad")} {...rest}>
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

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  label: ReactNode;
  hint?: ReactNode;
}

export function Checkbox({ label, hint, className, disabled, ...rest }: CheckboxProps) {
  return (
    <label className={cn("relative flex items-start gap-3 py-1.5", disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer", className)}>
      <input
        type="checkbox"
        disabled={disabled}
        className="peer mt-0.5 size-4 shrink-0 appearance-none rounded-[4px] border border-line-strong bg-surface transition-colors duration-150 checked:border-accent checked:bg-accent"
        {...rest}
      />
      <svg viewBox="0 0 16 16" aria-hidden className="pointer-events-none absolute mt-0.5 size-4 text-on-accent opacity-0 peer-checked:opacity-100">
        <path d="M4 8.5 7 11l5-6" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="min-w-0">
        <span className="block text-base text-ink">{label}</span>
        {hint && <span className="block text-sm text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export function Switch({ checked, onChange, label, hint, disabled }: SwitchProps) {
  return (
    <div className="flex items-start justify-between gap-6">
      <span className="min-w-0">
        <span className="block text-base font-medium text-ink">{label}</span>
        {hint && <span className="block text-sm text-ink-3">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors duration-150 disabled:opacity-50", checked ? "bg-accent" : "bg-line-strong")}
      >
        <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-surface transition-transform duration-150", checked && "translate-x-4")} />
      </button>
    </div>
  );
}
