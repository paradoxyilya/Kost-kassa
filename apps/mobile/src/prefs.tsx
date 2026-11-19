/** Настройки приложения на этом телефоне: тема и отклик сканера. Хранятся в AsyncStorage, не на сервере. */
import React, { createContext, useContext, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export type ThemePref = "system" | "light" | "dark";
export interface Prefs {
  theme: ThemePref;
  /** Короткая вибрация при скане: успешный — одна, ошибка — две. */
  scanVibrate: boolean;
}
export const DEFAULT_PREFS: Prefs = { theme: "system", scanVibrate: true };
const KEY = "kassa.prefs";

/** Чтение сохранённых настроек: неизвестные и битые значения заменяются значениями по умолчанию. */
export function parsePrefs(raw: string | null): Prefs {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    return {
      theme: v.theme === "light" || v.theme === "dark" || v.theme === "system" ? v.theme : DEFAULT_PREFS.theme,
      scanVibrate: typeof v.scanVibrate === "boolean" ? v.scanVibrate : DEFAULT_PREFS.scanVibrate,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const Ctx = createContext<{ prefs: Prefs; setPrefs: (p: Partial<Prefs>) => void }>({ prefs: DEFAULT_PREFS, setPrefs: () => {} });

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [prefs, set] = useState(DEFAULT_PREFS);
  useEffect(() => {
    void AsyncStorage.getItem(KEY)
      .then((raw) => set(parsePrefs(raw)))
      .catch(() => {});
  }, []);
  const setPrefs = (p: Partial<Prefs>) =>
    set((cur) => {
      const next = { ...cur, ...p };
      void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  return <Ctx.Provider value={{ prefs, setPrefs }}>{children}</Ctx.Provider>;
}
export const usePrefs = () => useContext(Ctx);
