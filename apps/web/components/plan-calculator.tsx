"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { PLANS, TRIAL_DAYS, type Feature } from "@kassa/shared";
import { cn, formatMoney } from "@kassa/ui";

type Need = "maxEmployees" | "maxRegisters" | "maxBranches";

const COUNTERS: { key: Need; label: string; max: number }[] = [
  { key: "maxEmployees", label: "Сотрудников", max: 50 },
  { key: "maxRegisters", label: "Касс", max: 30 },
  { key: "maxBranches", label: "Филиалов", max: 20 },
];

// мини-калькулятор под тарифами: что у вас есть и что нужно -> самый дешёвый подходящий тариф
export function PlanCalculator({ features }: { features: [Feature, string][] }) {
  const [counts, setCounts] = useState<Record<Need, number>>({ maxEmployees: 2, maxRegisters: 1, maxBranches: 1 });
  const [need, setNeed] = useState<Set<Feature>>(new Set());

  const fits = (p: (typeof PLANS)[number]) =>
    COUNTERS.every((c) => p[c.key] === null || counts[c.key] <= p[c.key]!) && [...need].every((f) => p.features.includes(f));
  const plan = PLANS.find(fits) ?? PLANS[PLANS.length - 1]!;
  // что именно не дало взять тариф подешевле - чтобы было понятно, за что платим
  const cheaper = PLANS[PLANS.indexOf(plan) - 1];
  const reason = cheaper
    ? [
        ...COUNTERS.filter((c) => cheaper[c.key] !== null && counts[c.key] > cheaper[c.key]!).map((c) => `${c.label.toLowerCase()} больше ${cheaper[c.key]}`),
        ...features.filter(([f]) => need.has(f) && !cheaper.features.includes(f))// «SMS», «ABC» не трогаем, остальное с маленькой буквы
        .map(([, label]) => (/^\p{Lu}\p{Ll}/u.test(label) ? label[0]!.toLowerCase() + label.slice(1) : label)),
      ]
    : [];

  const setCount = (k: Need, v: number, max: number) => setCounts((c) => ({ ...c, [k]: Math.min(max, Math.max(1, v)) }));
  const toggle = (f: Feature) =>
    setNeed((s) => {
      const next = new Set(s);
      if (next.has(f)) next.delete(f);
      else next.add(f);
      return next;
    });

  return (
    <div className="mt-12 grid gap-8 rounded-lg border border-line-strong bg-surface p-5 sm:p-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
      <div className="min-w-0">
        <h3 className="text-md font-semibold text-ink">Какой тариф нужен вам</h3>
        <p className="mt-1 text-base text-ink-2">Отметьте, сколько у вас людей и точек и что хотите вести в Kassa.</p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          {COUNTERS.map((c) => (
            <div key={c.key} className="flex items-center justify-between gap-2 rounded-md border border-line px-3 py-2 sm:flex-col sm:items-start">
              <span className="text-sm text-ink-2">{c.label}</span>
              <span className="flex items-center gap-1">
                <button type="button" aria-label={`${c.label}: меньше`} onClick={() => setCount(c.key, counts[c.key] - 1, c.max)} disabled={counts[c.key] <= 1} className="flex size-8 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink disabled:opacity-40">
                  <Minus size={16} />
                </button>
                <input
                  aria-label={c.label}
                  inputMode="numeric"
                  value={counts[c.key]}
                  onChange={(e) => setCount(c.key, Number(e.target.value.replace(/\D/g, "")) || 1, c.max)}
                  className="tnum h-8 w-12 rounded-md border border-line-strong bg-bg text-center text-base text-ink"
                />
                <button type="button" aria-label={`${c.label}: больше`} onClick={() => setCount(c.key, counts[c.key] + 1, c.max)} disabled={counts[c.key] >= c.max} className="flex size-8 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink disabled:opacity-40">
                  <Plus size={16} />
                </button>
              </span>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {features.map(([f, label]) => {
            const on = need.has(f);
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(f)}
                className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors duration-150", on ? "border-accent bg-accent-soft text-ink" : "border-line-strong text-ink-2 hover:bg-sunken hover:text-ink")}
              >
                {on && <Check size={14} className="text-accent-ink" />}
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-6 border-t border-line pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-12" aria-live="polite">
        <div>
          <p className="text-sm text-ink-3">Вам подойдёт</p>
          <p className="mt-1 text-xl font-semibold tracking-tight text-ink">«{plan.name}»</p>
          <p className="mt-3 flex items-baseline gap-2">
            <span className="tnum text-2xl font-semibold tracking-tight text-ink">{formatMoney(plan.priceMonthly)}</span>
            <span className="text-base text-ink-3">{plan.priceMonthly ? "в месяц" : "навсегда"}</span>
          </p>
          {plan.priceMonthly > 0 && <p className="tnum mt-1 text-sm text-ink-3">{formatMoney(plan.priceMonthly * 12)} в год</p>}
          <p className="mt-4 text-base text-ink-2">
            {reason.length ? `Потому что: ${reason.join(", ")}.` : plan.priceMonthly ? "" : "Бесплатного тарифа вам хватит — платить не за что."}
          </p>
        </div>
        <Link href="/login" className="inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 text-base font-medium text-on-accent transition-colors duration-150 hover:bg-accent-hover">
          {plan.priceMonthly ? `Попробовать ${TRIAL_DAYS} дней бесплатно` : "Начать бесплатно"}
        </Link>
      </div>
    </div>
  );
}
