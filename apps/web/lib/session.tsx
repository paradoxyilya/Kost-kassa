"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { PermissionCode } from "@kassa/shared";
import { Skeleton } from "@kassa/ui";
import { api, refreshSession, setAccessToken, type Me } from "./api";

interface SessionValue {
  status: "loading" | "guest" | "ready";
  me: Me | null;
  /** Принять результат входа или создания компании. */
  accept: (accessToken: string, me: Me) => void;
  reload: () => Promise<void>;
  logout: () => Promise<void>;
  can: (code: PermissionCode) => boolean;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<SessionValue["status"]>("loading");
  const [me, setMe] = useState<Me | null>(null);

  const reload = useCallback(async () => {
    try {
      setMe(await api<Me>("/auth/me"));
      setStatus("ready");
    } catch {
      setMe(null);
      setStatus("guest");
    }
  }, []);

  useEffect(() => {
    void refreshSession().then((ok) => (ok ? reload() : setStatus("guest")));
  }, [reload]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      me,
      accept: (token, next) => {
        setAccessToken(token);
        setMe(next);
        setStatus("ready");
      },
      reload,
      logout: async () => {
        await api("/auth/logout", { method: "POST" }).catch(() => {});
        setAccessToken(null);
        setMe(null);
        setStatus("guest");
      },
      can: (code) => !!me?.membership && (me.membership.isOwner || me.membership.permissions.includes(code)),
    }),
    [status, me, reload],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession вне SessionProvider");
  return ctx;
}

/** Пускает только вошедших с выбранной компанией; остальных ведёт на вход или создание компании. */
export function RequireSession({ children }: { children: React.ReactNode }) {
  const { status, me } = useSession();
  const router = useRouter();
  const ready = status === "ready" && !!me?.organization;

  useEffect(() => {
    if (status === "guest") router.replace("/login");
    else if (status === "ready" && !me?.organization) router.replace("/welcome");
  }, [status, me, router]);

  if (!ready) {
    return (
      <div className="flex h-dvh items-center justify-center" aria-busy="true" aria-label="Загрузка">
        <div className="flex w-64 flex-col gap-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
