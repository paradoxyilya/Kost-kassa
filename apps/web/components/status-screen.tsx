"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { RotateCcw, SearchX, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { Button, cn } from "@kassa/ui";
import { Logo } from "./logo";
import { useSession } from "@/lib/session";
import { useUxMsg } from "@/lib/messages/ux";

const link = "inline-flex h-11 items-center justify-center rounded-md px-5 text-base font-medium transition-colors duration-150";

// общий экран для 404 и ошибок: логотип, иконка, текст и куда пойти
function Screen({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg px-4">
      <header className="mx-auto flex h-16 w-full max-w-[1280px] items-center">
        <Link href="/">
          <Logo />
        </Link>
      </header>
      <main className="mx-auto flex w-full max-w-[460px] flex-1 flex-col items-center justify-center pb-24 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-sunken text-ink-2">{icon}</span>
        <h1 className="mt-5 text-xl font-semibold tracking-tight text-ink">{title}</h1>
        <p className="mt-2 text-base text-ink-2">{text}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">{children}</div>
      </main>
    </div>
  );
}

export function NotFoundScreen() {
  const { t } = useUxMsg();
  const { me } = useSession();
  return (
    <Screen icon={<SearchX size={26} />} title={t("notFoundTitle")} text={t("notFoundText")}>
      {me ? (
        <Link href="/dashboard" className={cn(link, "bg-accent text-on-accent hover:bg-accent-hover")}>
          {t("toCabinet")}
        </Link>
      ) : null}
      <Link href="/" className={cn(link, me ? "border border-line-strong text-ink hover:bg-sunken" : "bg-accent text-on-accent hover:bg-accent-hover")}>
        {t("toHome")}
      </Link>
    </Screen>
  );
}

export function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useUxMsg();
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <Screen icon={<TriangleAlert size={26} />} title={t("errorTitle")} text={t("errorText")}>
      <Button variant="primary" size="lg" icon={<RotateCcw size={18} />} onClick={reset}>
        {t("retry")}
      </Button>
      <Link href="/dashboard" className={cn(link, "border border-line-strong text-ink hover:bg-sunken")}>
        {t("toCabinet")}
      </Link>
      {error.digest && <p className="code mt-4 w-full text-xs text-ink-3">{error.digest}</p>}
    </Screen>
  );
}

// плашка сверху, когда пропал интернет. после возврата пару секунд показывает «связь восстановлена»
export function OfflineBanner() {
  const { t } = useUxMsg();
  const [state, setState] = useState<"online" | "offline" | "back">("online");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = () => {
      clearTimeout(timer);
      setState("offline");
    };
    const on = () => {
      setState("back");
      timer = setTimeout(() => setState("online"), 2500);
    };
    if (!navigator.onLine) setState("offline");
    window.addEventListener("offline", off);
    window.addEventListener("online", on);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("offline", off);
      window.removeEventListener("online", on);
    };
  }, []);
  if (state === "online") return null;
  return (
    <div role={state === "offline" ? "alert" : "status"} className="pointer-events-none fixed inset-x-0 top-3 z-[70] flex justify-center px-4">
      <p className={cn("flex max-w-[520px] animate-rise items-center gap-2 rounded-full px-4 py-2 text-sm font-medium shadow-pop", state === "offline" ? "bg-bad text-white" : "bg-ok text-white")}>
        {state === "offline" ? <WifiOff size={16} className="shrink-0" /> : <Wifi size={16} className="shrink-0" />}
        {state === "offline" ? t("offline") : t("online")}
      </p>
    </div>
  );
}
