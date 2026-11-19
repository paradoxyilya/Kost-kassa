"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { setUiLocale } from "@kassa/ui";
import { api } from "./api";
import { useSession } from "./session";

/**
 * Переводы интерфейса: русский, казахский, английский. Без внешних библиотек.
 * Язык выбирается переключателем; у вошедшего пользователя сохраняется в профиле (PATCH /auth/me/locale),
 * у гостя — в браузере. Подстановки: t("key", { n: 5 }) заменяет {n}.
 * Сообщения об ошибках, которые присылает сервер, пока на русском.
 */
export { LOCALES, type Locale, type I18nKey } from "@kassa/i18n";
import { LOCALES, DICT, ru, type Locale, type I18nKey } from "@kassa/i18n";

/** Формат дат и времени для языка. */
export const DATE_LOCALE: Record<Locale, string> = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB" };
/** Формат дат, который браузер действительно умеет: в части браузеров нет казахских данных ICU («M11 18, Wed») — тогда русский формат. */
function dateLocaleFor(locale: Locale): string {
  const want = DATE_LOCALE[locale];
  if (locale !== "kk") return want;
  try {
    // supportedLocalesOf может «соврать», поэтому проверяем результат: ноябрь должен выйти кириллицей («қараша»).
    return /[Ѐ-ӿ]/.test(new Date(2026, 10, 18).toLocaleDateString(want, { month: "long" })) ? want : "ru-RU";
  } catch {
    return "ru-RU";
  }
}

const STORAGE_KEY = "kassa:locale";
const isLocale = (v: unknown): v is Locale => v === "ru" || v === "kk" || v === "en";

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: I18nKey, vars?: Record<string, string | number>) => string;
  dateLocale: string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const [locale, setLocaleState] = useState<Locale>("ru");

  // Источник: язык из профиля, иначе выбор в этом браузере, иначе русский.
  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* приватный режим */
    }
    const fromProfile = me?.user.locale;
    if (isLocale(fromProfile)) setLocaleState(fromProfile);
    else if (isLocale(stored)) setLocaleState(stored);
  }, [me?.user.locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    (l: Locale) => {
      setLocaleState(l);
      try {
        localStorage.setItem(STORAGE_KEY, l);
      } catch {
        /* приватный режим */
      }
      if (me) void api("/auth/me/locale", { method: "PATCH", body: { locale: l } }).catch(() => {});
    },
    [me],
  );

  const value = useMemo<I18nValue>(() => {
    setUiLocale(locale);
    const dict = DICT[locale];
    return {
      locale,
      setLocale,
      dateLocale: dateLocaleFor(locale),
      t: (key, vars) => {
        let s = dict[key] ?? ru[key] ?? key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
        return s;
      },
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/** Название тарифа по коду (FREE, STANDARD, UNLIMITED) на языке интерфейса; неизвестный код — как прислал сервер. */
export function usePlanName() {
  const { t } = useI18n();
  return (code: string | null | undefined, fallback: string) => {
    const key = `common.plan.${code}`;
    return key in ru ? t(key as I18nKey) : fallback;
  };
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n вне I18nProvider");
  return ctx;
}

type Vars = Record<string, string | number | null | undefined>;
const fill = (s: string, vars?: Vars) => {
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v ?? ""));
  return s;
};

/**
 * Словарь отдельного раздела (лежит в lib/messages/*). Русский — эталон: казахский и английский
 * обязаны содержать те же ключи, иначе проект не соберётся.
 *   const useMsg = defineMessages({ ru: {...}, kk: {...}, en: {...} });
 *   const { t } = useMsg(); t("title")
 */
export function defineMessages<K extends string>(d: { ru: Record<K, string>; kk: Record<NoInfer<K>, string>; en: Record<NoInfer<K>, string> }) {
  return function useMessages() {
    const { locale, dateLocale } = useI18n();
    const dict = d[locale];
    const t = useCallback((key: K, vars?: Vars) => fill(dict[key] ?? d.ru[key] ?? key, vars), [dict]);
    return { t, locale, dateLocale };
  };
}

/** Число с подписью по правилам языка: plural(locale, n, ["товар","товара","товаров"], ["item","items"]). Казахский не склоняет. */
export function plural(locale: Locale, n: number, ru: [string, string, string], en: [string, string], kk: string) {
  if (locale === "kk") return kk;
  if (locale === "en") return n === 1 ? en[0] : en[1];
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? ru[2] : b === 1 ? ru[0] : b >= 2 && b <= 4 ? ru[1] : ru[2];
}

/** Переключатель языка: ҚАЗ / РУС / ENG. */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const { locale, setLocale, t } = useI18n();
  return (
    <select
      aria-label={t("common.language")}
      title={t("common.language")}
      value={locale}
      onChange={(e) => setLocale(e.target.value as Locale)}
      className={`h-10 rounded-md border border-line-strong bg-surface px-2 text-sm font-medium text-ink-2 hover:bg-sunken ${className}`}
    >
      {LOCALES.map((l) => (
        <option key={l.value} value={l.value}>
          {l.short}
        </option>
      ))}
    </select>
  );
}
