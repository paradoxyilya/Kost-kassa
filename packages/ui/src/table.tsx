import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "./cn";

/** Таблица: линии 1px, без зебры, числа выровнены вправо. */
/** Таблица прокручивается вбок внутри своей обёртки: на телефоне широкая таблица не растягивает всю страницу. */
export function Table({ className, ...rest }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="max-w-full min-w-0 overflow-x-auto">
      <table className={cn("w-full border-collapse text-base", className)} {...rest} />
    </div>
  );
}

export function Th({ className, align, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right" }) {
  return (
    <th
      className={cn(
        "h-10 border-b border-line-strong px-3 text-xs font-medium tracking-wide whitespace-nowrap text-ink-3 uppercase first:pl-0 last:pr-0",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
      {...rest}
    />
  );
}

export function Tr({ className, interactive, ...rest }: HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) {
  return <tr className={cn("border-b border-line", interactive && "cursor-pointer transition-colors duration-150 hover:bg-sunken/60", className)} {...rest} />;
}

export function Td({ className, align, num, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { align?: "left" | "right"; num?: boolean }) {
  return <td className={cn("h-12 px-3 first:pl-0 last:pr-0", (align === "right" || num) && "text-right", num && "num", className)} {...rest} />;
}
