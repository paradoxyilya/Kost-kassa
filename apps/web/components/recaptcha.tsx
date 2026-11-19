"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import { api } from "@/lib/api";

declare global {
  interface Window {
    grecaptcha?: {
      ready: (cb: () => void) => void;
      render: (el: HTMLElement, opts: Record<string, unknown>) => number;
      reset: (id?: number) => void;
      execute: (siteKey: string, opts: { action: string }) => Promise<string>;
    };
    __kassaRecaptchaLoad?: Promise<void>;
  }
}

interface CaptchaConfig {
  version: "v2" | "v3";
  siteKey: string;
  testMode: boolean;
}

export interface RecaptchaHandle {
  /** Токен для отправки формы: v2 — от отмеченной галочки (или "" если не отмечена), v3 — получается сейчас. */
  getToken: () => Promise<string>;
  /** Токен одноразовый: после отправки формы сбрасываем. */
  reset: () => void;
}

function loadScript(src: string): Promise<void> {
  window.__kassaRecaptchaLoad ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.defer = true;
    s.onload = () => window.grecaptcha!.ready(resolve);
    s.onerror = () => {
      window.__kassaRecaptchaLoad = undefined;
      reject(new Error("recaptcha"));
    };
    document.head.appendChild(s);
  });
  return window.__kassaRecaptchaLoad;
}

/**
 * Защита формы Google reCAPTCHA. Версию и ключ сайта сообщает сервер (/auth/captcha):
 *  • v2 — галочка «Я не робот»;
 *  • v3 — невидимая проверка, токен берётся при отправке формы для конкретного действия.
 * Токен в любом случае проверяет сервер — подделать его в браузере нельзя.
 */
export function Recaptcha({ action, error, ref }: { action: "login" | "register" | "reset"; error?: string; ref?: Ref<RecaptchaHandle> }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<number | null>(null);
  const token = useRef("");
  const config = useQuery({ queryKey: ["captcha-config"], queryFn: () => api<CaptchaConfig>("/auth/captcha"), staleTime: Infinity });
  const cfg = config.data;

  useImperativeHandle(ref, () => ({
    getToken: async () => {
      if (!cfg) return "";
      if (cfg.version === "v2") return token.current;
      try {
        await loadScript(`https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(cfg.siteKey)}&hl=ru`);
        return await window.grecaptcha!.execute(cfg.siteKey, { action });
      } catch {
        return "";
      }
    },
    reset: () => {
      token.current = "";
      if (cfg?.version === "v2" && widget.current != null) window.grecaptcha?.reset(widget.current);
    },
  }));

  useEffect(() => {
    if (!cfg) return;
    let cancelled = false;
    if (cfg.version === "v3") {
      // Загружаем заранее: Google собирает сигналы поведения, пока человек заполняет форму.
      void loadScript(`https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(cfg.siteKey)}&hl=ru`).catch(() => {});
      return;
    }
    if (!box.current || widget.current != null) return;
    const theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    loadScript("https://www.google.com/recaptcha/api.js?render=explicit&hl=ru")
      .then(() => {
        if (cancelled || !box.current || widget.current != null) return;
        widget.current = window.grecaptcha!.render(box.current, {
          sitekey: cfg.siteKey,
          theme,
          callback: (t: string) => (token.current = t),
          "expired-callback": () => (token.current = ""),
          "error-callback": () => (token.current = ""),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [cfg]);

  if (cfg?.version === "v3") {
    return (
      <div>
        <p className="text-xs text-ink-3">
          Форма защищена reCAPTCHA —{" "}
          <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
            конфиденциальность
          </a>{" "}
          и{" "}
          <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
            условия
          </a>{" "}
          Google.
        </p>
        {error && <p className="mt-1 text-sm text-bad">{error}</p>}
      </div>
    );
  }

  return (
    <div>
      <div ref={box} className="min-h-[78px]" />
      {config.isError && <p className="mt-1 text-sm text-bad">Не загрузилась проверка «Я не робот». Обновите страницу.</p>}
      {error && <p className="mt-1 text-sm text-bad">{error}</p>}
    </div>
  );
}
