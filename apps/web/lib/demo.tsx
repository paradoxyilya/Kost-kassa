"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSession } from "./session";

/**
 * Демо-режим: интерфейс показывает выдуманный магазин с продажами, чтобы было видно, как выглядят
 * выручка, отчёты и склад. Настоящие данные компании не трогаются. Переключатель запоминается
 * в этом браузере отдельно для каждой компании.
 */
interface DemoValue {
  demo: boolean;
  setDemo: (on: boolean) => void;
}

const DemoContext = createContext<DemoValue>({ demo: false, setDemo: () => {} });

const key = (orgId: string) => `kassa.demo.${orgId}`;

export function DemoProvider({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const orgId = me?.organization?.id ?? null;
  const [demo, setDemoState] = useState(false);

  useEffect(() => {
    if (!orgId) return setDemoState(false);
    try {
      setDemoState(localStorage.getItem(key(orgId)) === "1");
    } catch {
      setDemoState(false);
    }
  }, [orgId]);

  const setDemo = useCallback(
    (on: boolean) => {
      setDemoState(on);
      if (!orgId) return;
      try {
        if (on) localStorage.setItem(key(orgId), "1");
        else localStorage.removeItem(key(orgId));
      } catch {
        // Хранилище недоступно (приватный режим) — режим действует до перезагрузки.
      }
    },
    [orgId],
  );

  const value = useMemo(() => ({ demo, setDemo }), [demo, setDemo]);
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export const useDemo = () => useContext(DemoContext);
