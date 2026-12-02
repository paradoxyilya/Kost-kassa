"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Info, X } from "lucide-react";
import { cn } from "./cn";
import { uiText } from "./locale";

type ToastTone = "ok" | "warn" | "bad" | "info";

interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

type ToastFn = (t: { title: string; description?: string; tone?: ToastTone }) => void;

const ToastContext = createContext<ToastFn>(() => {});

export function useToast(): ToastFn {
  return useContext(ToastContext);
}

const icon: Record<ToastTone, ReactNode> = {
  ok: <Check size={16} />,
  warn: <AlertTriangle size={16} />,
  bad: <AlertTriangle size={16} />,
  info: <Info size={16} />,
};

const iconTone: Record<ToastTone, string> = {
  ok: "text-ok",
  warn: "text-warn",
  bad: "text-bad",
  info: "text-info",
};

let seq = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);

  const push = useCallback<ToastFn>(
    ({ title, description, tone = "ok" }) => {
      const id = ++seq;
      setItems((list) => [...list.slice(-2), { id, title, description, tone }]);
      setTimeout(() => dismiss(id), 4200);
    },
    [dismiss],
  );

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+var(--tabbar-h,0px))] z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:bottom-[calc(1.5rem+var(--tabbar-h,0px))] sm:items-end" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex w-full max-w-[380px] animate-rise items-start gap-3 rounded-md border border-line-strong bg-surface py-3 pr-2 pl-4 shadow-pop">
            <span className={cn("mt-0.5", iconTone[t.tone])}>{icon[t.tone]}</span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-medium text-ink">{t.title}</p>
              {t.description && <p className="mt-0.5 text-sm text-ink-2">{t.description}</p>}
            </div>
            <button aria-label={uiText("hide")} onClick={() => dismiss(t.id)} className="flex size-7 items-center justify-center rounded-sm text-ink-3 transition-colors duration-150 hover:bg-sunken hover:text-ink">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
