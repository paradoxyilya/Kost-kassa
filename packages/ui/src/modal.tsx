"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "./cn";
import { uiText } from "./locale";
import { IconButton } from "./button";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  // панель справа на всю высоту, для карточек
  side?: boolean;
}

// модалка. на телефоне лист снизу, на компе по центру или панель справа
export function Modal({ open, onClose, title, description, children, footer, size = "md", side }: ModalProps) {
  const panel = useRef<HTMLDivElement>(null);
  // onClose почти везде передают стрелкой, она новая на каждый рендер. раньше эффект из-за этого
  // перезапускался после каждой буквы и забирал фокус из поля - текст "сбрасывался". теперь только при открытии
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // если внутри есть autoFocus - не перебиваем его
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className={cn("fixed inset-0 z-50 flex", side ? "justify-end" : "items-end justify-center sm:items-center sm:p-6")}>
      <div className="absolute inset-0 animate-fade bg-overlay" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        className={cn(
          "relative flex max-h-full w-full flex-col border-line bg-surface shadow-pop outline-none",
          side
            ? "h-full animate-slide border-l sm:max-w-[480px]"
            : cn(
                "animate-rise rounded-t-lg border sm:rounded-lg",
                "max-h-[92dvh]",
                size === "sm" && "sm:max-w-[400px]",
                size === "md" && "sm:max-w-[520px]",
                size === "lg" && "sm:max-w-[720px]",
              ),
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-md font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-ink-2">{description}</p>}
          </div>
          <IconButton label={uiText("close")} size="sm" onClick={onClose} className="-mt-1 -mr-2">
            <X size={18} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-4 sm:px-6">{footer}</footer>}
      </div>
    </div>
  );
}
