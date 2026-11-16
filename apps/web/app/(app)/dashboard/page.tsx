"use client";

import { useMemo, useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { Button, formatMoney, formatMoneyShort, formatNumber, formatPercent, Segmented, Select, Stat, StatusDot, Table, Td, Th, Tr } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { ATTENTION, BRANCH_SALES, PAYMENT_SHARES, hourlySeries, kpis, revenueSeries, STAFF_SALES, topProducts, type Period } from "@/lib/mock";

const PERIOD_LABEL: Record<Period, string> = { today: "вчера", week: "прошлой неделе", month: "прошлому месяцу" };

function delta(v: number) {
  return (v >= 0 ? "+" : "−") + formatPercent(Math.abs(v));
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; value: number | null }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  const cur = payload.find((p) => p.dataKey === "current")?.value;
  const prev = payload.find((p) => p.dataKey === "previous")?.value;
  return (
    <div className="rounded-md border border-line-strong bg-surface px-3 py-2 shadow-pop">
      <p className="text-xs text-ink-3">{label}</p>
      {cur != null && <p className="num text-base font-medium text-ink">{formatMoney(cur)}</p>}
      {prev != null && <p className="num text-xs text-ink-3">было {formatMoney(prev)}</p>}
    </div>
  );
}

function ShareList({ rows, total }: { rows: { name: string; role?: string; share: number }[]; total: number }) {
  return (
    <ul className="flex flex-col">
      {rows.map((r) => (
        <li key={r.name} className="border-b border-line py-3 last:border-0">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-base text-ink">
              {r.name}
              {r.role && <span className="ml-2 text-sm text-ink-3">{r.role}</span>}
            </span>
            <span className="num text-base text-ink">{formatMoney(Math.round((total * r.share) / 100) * 100)}</span>
          </div>
          <div className="mt-2 h-1 rounded-full bg-sunken">
            <div className="h-1 rounded-full bg-accent-ink" style={{ width: `${r.share * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function DashboardPage() {
  const [period, setPeriod] = useState<Period>("today");
  const k = useMemo(() => kpis(period), [period]);
  const series = useMemo(() => revenueSeries(period), [period]);
  const hours = useMemo(() => hourlySeries(), []);
  const top = useMemo(() => topProducts(period), [period]);
  const peak = Math.max(...hours.map((h) => h.receipts));
  const vs = "к " + PERIOD_LABEL[period];

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader
        title="Обзор"
        sub="Понедельник, 16 ноября · обновлено только что"
        actions={
          <>
            <Select defaultValue="all" aria-label="Филиал" className="w-44">
              <option value="all">Вся сеть</option>
              <option>Абая, 52</option>
              <option>Сейфуллина, 410</option>
            </Select>
            <Segmented
              value={period}
              onChange={setPeriod}
              options={[
                { value: "today", label: "Сегодня" },
                { value: "week", label: "Неделя" },
                { value: "month", label: "Месяц" },
              ]}
            />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-y-6 border-y border-line-strong py-6 lg:grid-cols-4">
        <Stat label="Выручка" value={formatMoney(k.revenue.value)} delta={delta(k.revenue.delta)} deltaTone="ok" hint={vs} className="pr-4" />
        <Stat label="Средний чек" value={formatMoney(k.avg.value)} delta={delta(k.avg.delta)} deltaTone="ok" hint={vs} className="border-l border-line pl-4 sm:pl-6" />
        <Stat label="Маржа" value={formatPercent(k.margin.ratio)} delta={delta(k.margin.delta)} deltaTone="bad" hint={formatMoneyShort(k.margin.value)} className="pr-4 lg:border-l lg:border-line lg:pl-6" />
        <Stat label="Чеков" value={formatNumber(k.receipts.value)} delta={delta(k.receipts.delta)} deltaTone="ok" hint={vs} className="border-l border-line pl-4 sm:pl-6" />
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section
          title="Выручка"
          className="lg:col-span-2"
          aside={
            <span className="flex items-center gap-4">
              <span className="flex items-center gap-2">
                <span className="h-0.5 w-4 bg-accent-ink" />
                Сейчас
              </span>
              <span className="flex items-center gap-2">
                <span className="h-0 w-4 border-t border-dashed border-ink-3" />
                Прошлый период
              </span>
            </span>
          }
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} interval="preserveStartEnd" minTickGap={16} />
                <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 12 }} tickFormatter={(v: number) => (v >= 100_000_00 ? (v / 100_000_00).toFixed(1).replace(".", ",") + " млн" : v === 0 ? "0" : Math.round(v / 100_000) + " тыс")} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--line-strong)" }} />
                <Line dataKey="previous" stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                <Area dataKey="current" stroke="var(--accent-ink)" strokeWidth={2} fill="var(--accent-soft)" fillOpacity={0.7} dot={false} activeDot={{ r: 4, fill: "var(--accent-ink)", stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title="Чеки по часам" aside="пик в 18:00">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={hours} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap={4}>
                <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} interval={1} />
                <Bar dataKey="receipts" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                  {hours.map((h) => (
                    <Cell key={h.hour} fill={h.receipts === peak ? "var(--accent-ink)" : "var(--line-strong)"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section
          title="Топ товаров"
          className="lg:col-span-2"
          aside={
            <Button variant="ghost" size="sm" icon={<Download size={14} />}>
              Excel
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th className="w-8">№</Th>
                  <Th>Товар</Th>
                  <Th align="right">Продано</Th>
                  <Th align="right">Выручка</Th>
                  <Th align="right">Маржа</Th>
                </tr>
              </thead>
              <tbody>
                {top.map((t, i) => (
                  <Tr key={t.name}>
                    <Td className="tnum text-ink-3">{i + 1}</Td>
                    <Td className="max-w-0 min-w-40 truncate">{t.name}</Td>
                    <Td num>{formatNumber(t.qty)}</Td>
                    <Td num>{formatMoney(t.revenue)}</Td>
                    <Td num className="text-ink-2">
                      {formatPercent(t.margin)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Section>

        <div className="flex min-w-0 flex-col gap-8">
          <Section title="Требует внимания" aside={String(ATTENTION.length)}>
            <ul className="flex flex-col">
              {ATTENTION.map((a) => (
                <li key={a.text} className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 last:border-0">
                  <StatusDot tone={a.tone}>
                    <span className="text-ink">{a.text}</span>
                  </StatusDot>
                  <span className="shrink-0 text-xs text-ink-3">{a.meta}</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="По точкам">
            <ShareList rows={BRANCH_SALES} total={k.revenue.value} />
          </Section>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section title="Продажи по сотрудникам" className="lg:col-span-2">
          <ShareList rows={STAFF_SALES} total={k.revenue.value} />
        </Section>
        <Section title="Способы оплаты">
          <ShareList rows={PAYMENT_SHARES} total={k.revenue.value} />
        </Section>
      </div>
    </div>
  );
}
