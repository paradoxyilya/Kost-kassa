"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button, EmptyState, formatMoney, formatMoneyShort, formatNumber, Skeleton, Stat, StatusDot } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { errorText } from "@/lib/admin";
import { api } from "@/lib/api";

interface Overview {
  organizations: { total: number; active: number; pending: number; blocked: number; newToday: number; activeToday: number };
  users: { total: number; blocked: number };
  registers: { active: number; openShifts: number };
  receipts: { today: number; revenueToday: number; fiscal: Record<string, number> };
  revenue: { arr: number; mrr: number; paying: number };
  registrations: { date: string; count: number }[];
  server: { cpuPercent: number; loadAvg: number[]; memory: { rss: number; heapUsed: number; heapTotal: number; systemFree: number; systemTotal: number }; uptimeSec: number; node: string };
}

const mb = (b: number) => `${Math.round(b / 1024 / 1024)} МБ`;
const uptime = (s: number) => (s >= 86_400 ? `${Math.floor(s / 86_400)} д ${Math.floor((s % 86_400) / 3600)} ч` : s >= 3600 ? `${Math.floor(s / 3600)} ч ${Math.floor((s % 3600) / 60)} мин` : `${Math.floor(s / 60)} мин`);

function Meter({ label, value, max, text }: { label: string; value: number; max: number; text: string }) {
  const ratio = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="border-b border-line py-3 last:border-0">
      <div className="flex justify-between text-base">
        <span className="text-ink-2">{label}</span>
        <span className="num text-ink">{text}</span>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-sunken">
        <div className={ratio > 0.85 ? "h-1.5 rounded-full bg-bad" : ratio > 0.6 ? "h-1.5 rounded-full bg-warn" : "h-1.5 rounded-full bg-accent-ink"} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

export default function AdminOverviewPage() {
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api<Overview>("/admin/overview"), refetchInterval: 30_000 });

  if (q.isError) {
    return (
      <EmptyState title="Не получилось загрузить метрики" action={<Button onClick={() => void q.refetch()}>Повторить</Button>}>
        {errorText(q.error)}
      </EmptyState>
    );
  }
  const d = q.data;
  const fiscalSent = d ? (d.receipts.fiscal.SENT ?? 0) : 0;
  const fiscalWaiting = d ? (d.receipts.fiscal.PENDING ?? 0) + (d.receipts.fiscal.OFFLINE ?? 0) : 0;
  const regTotal = d?.registrations.reduce((s, r) => s + r.count, 0) ?? 0;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader title="Обзор платформы" sub="Обновляется каждые 30 секунд" />

      {!d ? (
        <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-y-6 border-y border-line-strong py-6 lg:grid-cols-4">
          <Stat label="ARR" value={formatMoneyShort(d.revenue.arr)} hint={`MRR ${formatMoney(d.revenue.mrr)} · платящих ${d.revenue.paying}`} className="pr-4" />
          <Stat label="Активны сегодня" value={formatNumber(d.organizations.activeToday)} hint={`из ${d.organizations.total} компаний · новых ${d.organizations.newToday}`} className="border-l border-line pl-4 sm:pl-6" />
          <Stat label="Чеков сегодня" value={formatNumber(d.receipts.today)} hint={`${formatMoneyShort(d.receipts.revenueToday)} · в ОФД ${fiscalSent}, ждут ${fiscalWaiting}`} className="pr-4 lg:border-l lg:border-line lg:pl-6" />
          <Stat label="Активных касс" value={formatNumber(d.registers.active)} hint={`открытых смен ${d.registers.openShifts}`} className="border-l border-line pl-4 sm:pl-6" />
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-3">
        <Section title="Регистрации компаний" aside={d ? `${regTotal} за 30 дней` : undefined} className="lg:col-span-2">
          <div className="h-64">
            {d && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.registrations} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap={3}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="date" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} tickFormatter={(v: string) => v.slice(8, 10) + "." + v.slice(5, 7)} interval="preserveStartEnd" minTickGap={24} />
                  <YAxis width={28} allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 12 }} />
                  <Tooltip
                    cursor={{ fill: "var(--sunken)" }}
                    content={({ active, payload, label }) =>
                      active && payload?.length ? (
                        <div className="rounded-md border border-line-strong bg-surface px-3 py-2 shadow-pop">
                          <p className="text-xs text-ink-3">{new Date(String(label)).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}</p>
                          <p className="num text-base font-medium text-ink">{payload[0]!.value} компаний</p>
                        </div>
                      ) : null
                    }
                  />
                  <Bar dataKey="count" fill="var(--accent-ink)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Section>

        <Section title="Нагрузка сервера" aside={d ? `работает ${uptime(d.server.uptimeSec)}` : undefined}>
          {d && (
            <div>
              <Meter label="CPU процесса API" value={d.server.cpuPercent} max={100} text={`${d.server.cpuPercent} %`} />
              <Meter label="Память процесса" value={d.server.memory.rss} max={d.server.memory.systemTotal} text={mb(d.server.memory.rss)} />
              <Meter label="Память системы" value={d.server.memory.systemTotal - d.server.memory.systemFree} max={d.server.memory.systemTotal} text={`${mb(d.server.memory.systemTotal - d.server.memory.systemFree)} из ${mb(d.server.memory.systemTotal)}`} />
              <p className="mt-3 text-sm text-ink-3">
                Node {d.server.node} ·{" "}
                <Link href="/admin/system" className="text-accent-ink hover:underline">
                  состояние сервисов
                </Link>
              </p>
            </div>
          )}
        </Section>
      </div>

      {d && (
        <div className="grid gap-8 lg:grid-cols-3">
          <Section title="Компании по статусам">
            <ul>
              {[
                { tone: "ok" as const, label: "Активны", n: d.organizations.active, href: "/admin/organizations?status=ACTIVE" },
                { tone: "warn" as const, label: "На модерации", n: d.organizations.pending, href: "/admin/organizations?status=PENDING" },
                { tone: "bad" as const, label: "Заблокированы", n: d.organizations.blocked, href: "/admin/organizations?status=BLOCKED" },
              ].map((r) => (
                <li key={r.label} className="flex items-center justify-between border-b border-line py-2.5 last:border-0">
                  <StatusDot tone={r.tone}>
                    <Link href={r.href} className="text-ink hover:underline">
                      {r.label}
                    </Link>
                  </StatusDot>
                  <span className="num text-ink">{r.n}</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Пользователи">
            <ul>
              <li className="flex justify-between border-b border-line py-2.5">
                <span className="text-ink-2">Всего</span>
                <span className="num text-ink">{formatNumber(d.users.total)}</span>
              </li>
              <li className="flex justify-between py-2.5">
                <Link href="/admin/users?filter=blocked" className="text-ink-2 hover:underline">
                  Заблокированы
                </Link>
                <span className={d.users.blocked ? "num text-bad" : "num text-ink"}>{d.users.blocked}</span>
              </li>
            </ul>
          </Section>
          <Section title="Требует внимания">
            <ul>
              {d.organizations.pending > 0 && (
                <li className="border-b border-line py-2.5">
                  <StatusDot tone="warn">
                    <Link href="/admin/organizations?status=PENDING" className="text-ink hover:underline">
                      {d.organizations.pending} компаний ждут модерации
                    </Link>
                  </StatusDot>
                </li>
              )}
              {fiscalWaiting > 0 && (
                <li className="border-b border-line py-2.5">
                  <StatusDot tone="warn">{fiscalWaiting} чеков ждут отправки в ОФД</StatusDot>
                </li>
              )}
              {d.receipts.fiscal.FAILED ? (
                <li className="border-b border-line py-2.5">
                  <StatusDot tone="bad">{d.receipts.fiscal.FAILED} чеков с ошибкой ОФД</StatusDot>
                </li>
              ) : null}
              {!d.organizations.pending && !fiscalWaiting && !d.receipts.fiscal.FAILED && <li className="py-2.5 text-base text-ink-2">Всё спокойно.</li>}
            </ul>
          </Section>
        </div>
      )}
    </div>
  );
}
