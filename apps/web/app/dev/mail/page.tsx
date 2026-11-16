"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Inbox } from "lucide-react";
import { cn, EmptyState } from "@kassa/ui";
import { Logo } from "@/components/logo";
import { api } from "@/lib/api";

interface Mail {
  id: number;
  to: string;
  subject: string;
  html: string;
  at: string;
}

/** Тестовый почтовый ящик: показывает письма, которые сервер отправил в демо-режиме (DEV_MAILBOX). */
export default function DevMailPage() {
  const query = useQuery({ queryKey: ["dev-mail"], queryFn: () => api<Mail[]>("/dev/mail"), refetchInterval: 3000, retry: false });
  const [selected, setSelected] = useState<number | null>(null);
  const mails = query.data ?? [];
  const current = mails.find((m) => m.id === selected) ?? mails[0];

  return (
    <div className="mx-auto flex min-h-dvh max-w-[1120px] flex-col px-4 sm:px-8">
      <header className="flex h-16 items-center justify-between border-b border-line">
        <Link href="/login">
          <Logo />
        </Link>
        <span className="text-sm text-ink-3">Тестовый ящик · обновляется сам</span>
      </header>
      {query.isError ? (
        <EmptyState icon={<Inbox size={24} />} title="Тестовый ящик выключен">
          Он работает только в демо-режиме. На боевом сервере письма уходят на настоящую почту.
        </EmptyState>
      ) : !current ? (
        <EmptyState icon={<Inbox size={24} />} title="Писем пока нет">
          Запросите код на странице входа — письмо появится здесь через пару секунд.
        </EmptyState>
      ) : (
        <div className="grid flex-1 gap-6 py-6 lg:grid-cols-[320px_1fr]">
          <ul className="flex flex-col">
            {mails.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setSelected(m.id)} className={cn("w-full rounded-md px-3 py-3 text-left transition-colors duration-150", m.id === current.id ? "bg-sunken" : "hover:bg-sunken/60")}>
                  <span className="block truncate text-base font-medium text-ink">{m.subject}</span>
                  <span className="mt-0.5 flex justify-between gap-3 text-xs text-ink-3">
                    <span className="truncate">{m.to}</span>
                    <span className="num shrink-0">{new Date(m.at).toLocaleTimeString("ru-RU")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <iframe title={current.subject} srcDoc={current.html} sandbox="" className="h-[640px] w-full rounded-lg border border-line-strong bg-[#f7f6f3]" />
        </div>
      )}
    </div>
  );
}
