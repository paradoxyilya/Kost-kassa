"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BarChart3, PackageOpen } from "lucide-react";
import { Button, cn } from "@kassa/ui";
import { useDemo } from "@/lib/demo";
import { useSession } from "@/lib/session";
import { useStartMsg } from "@/lib/messages/start";

type Choice = "empty" | "demo";

const OPTIONS: { value: Choice; icon: typeof PackageOpen }[] = [
  { value: "empty", icon: PackageOpen },
  { value: "demo", icon: BarChart3 },
];

/**
 * Первый экран после регистрации: у новой компании нет ни товаров, ни продаж — спрашиваем, с чего начать.
 * Склад настоящей компании не заполняем выдуманными товарами: попробовать кассу и отчёты можно в демо-режиме,
 * он работает в браузере и данные компании не трогает.
 */
export default function StartPage() {
  const router = useRouter();
  const { me } = useSession();
  const { setDemo } = useDemo();
  const [choice, setChoice] = useState<Choice>("empty");
  const { t } = useStartMsg();

  const go = () => {
    if (choice === "demo") {
      setDemo(true);
      return router.replace("/dashboard");
    }
    setDemo(false);
    router.replace("/stock");
  };

  return (
    <div className="mx-auto flex max-w-[720px] flex-col gap-8 py-4">
      <div>
        <p className="text-base text-ink-3">{me?.organization?.name}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{t("title")}</h1>
        <p className="mt-2 text-base text-ink-2">{t("text")}</p>
      </div>
      <div role="radiogroup" aria-label={t("where")} className="flex flex-col gap-3">
        {OPTIONS.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={choice === o.value}
            onClick={() => setChoice(o.value)}
            className={cn(
              "flex items-start gap-4 rounded-lg border p-5 text-left transition-colors duration-150",
              choice === o.value ? "border-accent-ink bg-accent-soft/50" : "border-line-strong hover:bg-sunken/60",
            )}
          >
            <o.icon size={22} className={cn("mt-0.5 shrink-0", choice === o.value ? "text-accent-ink" : "text-ink-3")} />
            <span>
              <span className="block text-md font-medium text-ink">{t(`${o.value}.title`)}</span>
              <span className="mt-1 block text-base text-ink-2">{t(`${o.value}.text`)}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" size="lg" onClick={go}>
          {t("continue")}
        </Button>
        <Button size="lg" variant="ghost" onClick={() => router.replace("/dashboard")}>
          {t("skip")}
        </Button>
      </div>
    </div>
  );
}
