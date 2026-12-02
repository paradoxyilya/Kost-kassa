"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CheckCircle2, ChevronRight, Circle, Download, PackagePlus, PlayCircle, Receipt, ScanLine } from "lucide-react";
import { Button, cn, EmptyState, formatMoney, formatMoneyShort, formatNumber, formatPercent, Segmented, Select, Stat, StatusDot, Table, Td, Th, Tr } from "@kassa/ui";
import { useQuery } from "@tanstack/react-query";
import { PageHeader, Section } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { useStoreData } from "@/lib/catalog";
import { useDemo } from "@/lib/demo";
import { ATTENTION, BRANCH_SALES, heatmapSeries, PAYMENT_SHARES, hourlySeries, kpis, revenueSeries, STAFF_SALES, topProducts, type Period } from "@/lib/mock";
import { dashboardKey } from "@/lib/pos";
import { useSession } from "@/lib/session";
import { useDashMsg } from "@/lib/messages/dashboard";

const pick = (c: { delta?: string; tone: "ok" | "bad" | "neutral" }) => ({ delta: c.delta, deltaTone: c.tone });

function delta(v: number) {
  return (v >= 0 ? "+" : "−") + formatPercent(Math.abs(v));
}

type DashT = ReturnType<typeof useDashMsg>["t"];
const KNOWN_METHODS = ["CASH", "CARD", "KASPI_QR", "TRANSFER", "BONUS"] as const;
const methodName = (t: DashT, m: string, label?: string) => ((KNOWN_METHODS as readonly string[]).includes(m) ? t(`m.${m as (typeof KNOWN_METHODS)[number]}`) : (label ?? m));
const methodShort = (t: DashT, m: string) => (m === "CASH" || m === "CARD" || m === "KASPI_QR" ? t(`short.${m}`) : methodName(t, m));
// подпись оси: "1,2 млн", "350 тыс", "900 ₸"
const axisMoney = (t: DashT, v: number) => (v >= 100_000_00 ? (v / 100_000_00).toFixed(1).replace(".", ",") + t("mln") : v === 0 ? "0" : v >= 100_000 ? Math.round(v / 100_000) + t("thousand") : Math.round(v / 100) + " ₸");

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; value: number | null }[]; label?: string }) {
  const { t } = useDashMsg();
  if (!active || !payload?.length) return null;
  const cur = payload.find((p) => p.dataKey === "current")?.value;
  const prev = payload.find((p) => p.dataKey === "previous")?.value;
  return (
    <div className="rounded-md border border-line-strong bg-surface px-3 py-2 shadow-pop">
      <p className="text-xs text-ink-3">{label}</p>
      {cur != null && <p className="num text-base font-medium text-ink">{formatMoney(cur)}</p>}
      {prev != null && <p className="num text-xs text-ink-3">{t("was", { x: formatMoney(prev) })}</p>}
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

// тепловая карта: строки - дни недели (с понедельника), столбцы - часы с 7 до 23.
// чем темнее ячейка, тем больше чеков; ярче всех - самый оживлённый слот
const HEAT_HOURS = Array.from({ length: 17 }, (_, i) => i + 7);
const HEAT_ROWS = [1, 2, 3, 4, 5, 6, 0]; // EXTRACT(DOW): 0 - воскресенье

type HeatCell = { dow: number; hour: number; receipts: number };

// короткое название дня недели по коду SQL (0 - воскресенье); 2026-11-16 - понедельник
const dayShort = (dow: number, locale: string) => new Date(Date.UTC(2026, 10, 16 + ((dow + 6) % 7))).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" });
const busiestCell = (cells: HeatCell[]) => cells.reduce<HeatCell | null>((best, c) => (c.receipts > (best?.receipts ?? 0) ? c : best), null);

function ActivityHeatmap({ days, cells }: { days: number; cells: HeatCell[] }) {
  const { t, dateLocale } = useDashMsg();
  const dayLabel = (dow: number) => dayShort(dow, dateLocale);
  const byCell = useMemo(() => new Map(cells.map((c) => [`${c.dow}:${c.hour}`, c.receipts])), [cells]);
  const max = cells.reduce((m, c) => Math.max(m, c.receipts), 0);
  const peak = busiestCell(cells);

  if (!max) return <p className="text-base text-ink-3">{t("heatEmpty")}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <div className="grid min-w-[34rem] gap-[3px]" style={{ gridTemplateColumns: `2.75rem repeat(${HEAT_HOURS.length}, minmax(0, 1fr))` }}>
          <span />
          {HEAT_HOURS.map((h) => (
            <span key={h} className="pb-1 text-center text-xs tnum text-ink-3">
              {h % 3 === 1 ? h : ""}
            </span>
          ))}
          {HEAT_ROWS.map((dow) => (
            <Fragment key={dow}>
              <span className="flex items-center text-xs text-ink-3">{dayLabel(dow)}</span>
              {HEAT_HOURS.map((h) => {
                const v = byCell.get(`${dow}:${h}`) ?? 0;
                const isPeak = !!peak && peak.dow === dow && peak.hour === h;
                return (
                  <span
                    key={h}
                    title={t("heatCell", { d: dayLabel(dow), h: `${h}:00`, n: formatNumber(v) })}
                    className={cn("h-6 rounded-[3px]", v === 0 && "bg-sunken", isPeak && "outline outline-1 outline-offset-1 outline-ink")}
                    style={v ? { background: `color-mix(in srgb, var(--accent-ink) ${Math.round(14 + (v / max) * 86)}%, var(--sunken))` } : undefined}
                  />
                );
              })}
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-3">
        <span>{t("heatHint", { n: days })}</span>
        <span className="flex items-center gap-2">
          {t("heatLess")}
          {[0.12, 0.35, 0.6, 0.85, 1].map((k) => (
            <span key={k} className="h-3 w-3 rounded-[2px]" style={{ background: `color-mix(in srgb, var(--accent-ink) ${Math.round(14 + k * 86)}%, var(--sunken))` }} />
          ))}
          {t("heatMore")}
        </span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { demo } = useDemo();
  return demo ? <DemoDashboard /> : <RealDashboard />;
}

interface Dashboard {
  kpis: {
    revenue: { value: number; previous: number };
    receipts: { value: number; previous: number };
    avg: { value: number; previous: number };
    discount: number;
    refunds: { value: number; count: number };
    margin: { value: number; ratio: number; previousRatio: number } | null;
  };
  series: { label: string; date?: string; current: number | null; previous: number }[];
  hours: { hour: string; receipts: number }[];
  top: { name: string; qty: number; revenue: number; margin: number | null }[];
  payments: { method: string; label: string; amount: number }[];
  staff: { name: string; revenue: number; receipts: number }[];
  branches: { name: string; revenue: number }[];
  recent: { id: string; number: string; type: "SALE" | "REFUND"; completedAt: string; total: number; cashier: string; methods: string[]; fiscal: string | null }[];
  heatmap: { days: number; cells: HeatCell[] };
}


// изменение к прошлому периоду "+12 %", если прошлого нет - ничего
function change(cur: number, prev: number): { delta?: string; tone: "ok" | "bad" | "neutral" } {
  if (!prev) return { tone: "neutral" };
  const d = (cur - prev) / prev;
  return { delta: delta(d), tone: d > 0 ? "ok" : d < 0 ? "bad" : "neutral" };
}

// доли для полосок: сумма -> share 0..1
function shares<T extends { revenue?: number; amount?: number }>(rows: T[]) {
  const total = rows.reduce((s, r) => s + (r.revenue ?? r.amount ?? 0), 0);
  return { total, rows: rows.map((r) => ({ ...r, share: total ? (r.revenue ?? r.amount ?? 0) / total : 0 })) };
}

function Bars({ rows }: { rows: { name: string; sub?: string; value: number; share: number }[] }) {
  return (
    <ul className="flex flex-col">
      {rows.map((r) => (
        <li key={r.name} className="border-b border-line py-3 last:border-0">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate text-base text-ink">
              {r.name}
              {r.sub && <span className="ml-2 text-sm text-ink-3">{r.sub}</span>}
            </span>
            <span className="num text-base text-ink">{formatMoney(r.value)}</span>
          </div>
          <div className="mt-2 h-1 rounded-full bg-sunken">
            <div className="h-1 rounded-full bg-accent-ink" style={{ width: `${r.share * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// настоящий обзор компании по пробитым чекам
function RealDashboard() {
  const { setDemo } = useDemo();
  const { me } = useSession();
  const { products, isLoading } = useStoreData();
  const { t, dateLocale } = useDashMsg();
  const [period, setPeriod] = useState<Period>("today");
  const allowed = !!me?.membership && (me.membership.isOwner || me.membership.permissions.includes("reports.sales.view"));
  const q = useQuery({ queryKey: [...dashboardKey, period], queryFn: () => api<Dashboard>(`/reports/dashboard?period=${period}`), enabled: allowed, refetchInterval: 60_000, refetchOnWindowFocus: true });
  const today = new Date().toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long" });
  const low = products.filter((p) => p.stock < p.min).length;
  const d = q.data;
  const hasSales = !!d && d.kpis.receipts.value > 0;
  const vs = t(`vs.${period}`);
  const hint = t(`hint.${period}`);
  const chartSeries = d?.series.map((s) => (s.date ? { ...s, label: new Date(`${s.date}T00:00:00`).toLocaleDateString(dateLocale, { day: "numeric", month: "short" }) } : s));
  const peak = d ? Math.max(...d.hours.map((h) => h.receipts)) : 0;
  const peakHour = d?.hours.find((h) => h.receipts === peak && peak > 0)?.hour;
  const heatPeak = useMemo(() => {
    const best = d ? busiestCell(d.heatmap.cells) : null;
    return best ? { day: dayShort(best.dow, dateLocale), hour: `${best.hour}:00` } : null;
  }, [d, dateLocale]);

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader
        title={t("title")}
        sub={(today[0]!.toUpperCase() + today.slice(1)) + (q.dataUpdatedAt ? t("updatedAt", { t: new Date(q.dataUpdatedAt).toLocaleTimeString(dateLocale, { hour: "2-digit", minute: "2-digit" }) }) : "")}
        actions={
          allowed ? (
            <Segmented
              value={period}
              onChange={setPeriod}
              options={[
                { value: "today", label: t("today") },
                { value: "week", label: t("week") },
                { value: "month", label: t("month") },
              ]}
            />
          ) : undefined
        }
      />

      {!isLoading && <GettingStarted products={products.length} />}

      {!allowed ? (
        <EmptyState icon={<Receipt size={24} />} title={t("noAccess")}>
          {t("noAccessText")}
        </EmptyState>
      ) : q.error ? (
        <EmptyState icon={<Receipt size={24} />} title={t("loadFailed")} action={<Button onClick={() => void q.refetch()}>{t("retry")}</Button>}>
          {q.error instanceof ApiError ? q.error.message : t("checkNetwork")}
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-y-6 border-y border-line-strong py-6 lg:grid-cols-4" aria-busy={q.isLoading}>
            <div className="min-w-0 pr-4">
              <Stat label={t("revenue")} value={formatMoney(d?.kpis.revenue.value ?? 0)} {...pick(change(d?.kpis.revenue.value ?? 0, d?.kpis.revenue.previous ?? 0))} hint={d?.kpis.refunds?.value ? t("refundsHint", { x: formatMoneyShort(d.kpis.refunds.value) }) : d?.kpis.revenue.previous ? vs : hint} />
              {period !== "today" && <Sparkline values={(d?.series ?? []).map((s) => s.current ?? 0)} />}
            </div>
            <Stat label={t("avg")} value={hasSales ? formatMoney(d!.kpis.avg.value) : "—"} {...pick(change(d?.kpis.avg.value ?? 0, d?.kpis.avg.previous ?? 0))} hint={hasSales ? (d!.kpis.avg.previous ? vs : hint) : t("noReceipts")} className="border-l border-line pl-4 sm:pl-6" />
            <Stat
              label={t("margin")}
              value={hasSales && d!.kpis.margin ? formatPercent(d!.kpis.margin.ratio) : "—"}
              hint={!d?.kpis.margin && hasSales ? t("noMarginRight") : hasSales && d!.kpis.margin ? formatMoneyShort(d!.kpis.margin.value) : t("noSales")}
              className="pr-4 lg:border-l lg:border-line lg:pl-6"
            />
            <Stat label={t("receipts")} value={formatNumber(d?.kpis.receipts.value ?? 0)} {...pick(change(d?.kpis.receipts.value ?? 0, d?.kpis.receipts.previous ?? 0))} hint={d?.kpis.receipts.previous ? vs : hint} className="border-l border-line pl-4 sm:pl-6" />
          </div>

          {!q.isLoading && !hasSales && (
            <EmptyState
        icon={<Receipt size={24} />}
        title={t("emptyTitle")}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link href={products.length ? "/pos" : "/stock"} className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-base font-medium text-on-accent hover:bg-accent-hover">
              {products.length ? <ScanLine size={18} /> : <PackagePlus size={18} />}
              {products.length ? t("openPos") : t("addProducts")}
            </Link>
            <Button icon={<PlayCircle size={18} />} onClick={() => setDemo(true)}>
              {t("seeDemo")}
            </Button>
          </div>
        }
      >
        {period === "today" ? t("emptyToday") : t("emptyPeriod")} {t("emptyText")}
            </EmptyState>
          )}

          {hasSales && d && (
            <>
              <div className="grid gap-8 lg:grid-cols-3">
                <Section
                  title={t("revenue")}
                  className="lg:col-span-2"
                  aside={
                    <span className="flex items-center gap-4">
                      <span className="flex items-center gap-2">
                        <span className="h-0.5 w-4 bg-accent-ink" />
                        {t("now")}
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="h-0 w-4 border-t border-dashed border-ink-3" />
                        {t("previous")}
                      </span>
                    </span>
                  }
                >
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={chartSeries} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                        <CartesianGrid vertical={false} stroke="var(--line)" />
                        <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} interval="preserveStartEnd" minTickGap={16} />
                        <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 12 }} tickFormatter={(v: number) => axisMoney(t, v)} />
                        <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--line-strong)" }} />
                        <Line dataKey="previous" stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                        <Area dataKey="current" stroke="var(--accent-ink)" strokeWidth={2} fill="var(--accent-soft)" fillOpacity={0.7} dot={false} activeDot={{ r: 4, fill: "var(--accent-ink)", stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </Section>

                <Section title={t("byHour")} aside={peakHour ? t("peak", { h: peakHour }) : undefined}>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={d.hours.slice(7, 24)} margin={{ top: 8, right: 0, bottom: 0, left: 0 }} barCategoryGap={4}>
                        <XAxis dataKey="hour" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} interval={1} />
                        <Bar dataKey="receipts" radius={[2, 2, 0, 0]} isAnimationActive={false}>
                          {d.hours.slice(7, 24).map((h) => (
                            <Cell key={h.hour} fill={h.receipts === peak ? "var(--accent-ink)" : "var(--line-strong)"} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Section>
              </div>

              <Section title={t("heatTitle")} aside={heatPeak ? t("heatPeak", { d: heatPeak.day, h: heatPeak.hour }) : undefined}>
                <ActivityHeatmap days={d.heatmap.days} cells={d.heatmap.cells} />
              </Section>

              <div className="grid gap-8 lg:grid-cols-3">
                <Section title={t("top")} className="lg:col-span-2">
                  <div className="overflow-x-auto">
                    <Table>
                      <thead>
                        <tr>
                          <Th className="w-8">№</Th>
                          <Th>{t("product")}</Th>
                          <Th align="right">{t("sold")}</Th>
                          <Th align="right">{t("revenue")}</Th>
                          {d.kpis.margin && <Th align="right">{t("margin")}</Th>}
                        </tr>
                      </thead>
                      <tbody>
                        {d.top.map((p, i) => (
                          <Tr key={p.name}>
                            <Td className="tnum text-ink-3">{i + 1}</Td>
                            <Td className="max-w-0 min-w-40 truncate">{p.name}</Td>
                            <Td num>{formatNumber(p.qty)}</Td>
                            <Td num>{formatMoney(p.revenue)}</Td>
                            {d.kpis.margin && (
                              <Td num className="text-ink-2">
                                {p.margin == null ? "—" : formatPercent(p.margin)}
                              </Td>
                            )}
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </Section>

                <div className="flex min-w-0 flex-col gap-8">
                  <Section title={t("payments")}>
                    <Bars rows={shares(d.payments).rows.map((p) => ({ name: methodName(t, p.method, p.label), value: p.amount, share: p.share }))} />
                  </Section>
                  {d.branches.length > 1 && (
                    <Section title={t("byBranch")}>
                      <Bars rows={shares(d.branches).rows.map((b) => ({ name: b.name, value: b.revenue, share: b.share }))} />
                    </Section>
                  )}
                </div>
              </div>

              <div className="grid gap-8 lg:grid-cols-3">
                <Section title={t("recent")} className="lg:col-span-2" aside={<Link href="/sales" className="text-accent-ink hover:underline">{t("allReceipts")}</Link>}>
                  <div className="overflow-x-auto">
                    <Table>
                      <thead>
                        <tr>
                          <Th>№</Th>
                          <Th>{t("time")}</Th>
                          <Th>{t("cashier")}</Th>
                          <Th>{t("payment")}</Th>
                          <Th align="right">{t("sum")}</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {d.recent.map((r) => (
                          <Tr key={r.id}>
                            <Td className="tnum">{r.number}</Td>
                            <Td className="tnum text-ink-2">{new Date(r.completedAt).toLocaleString(dateLocale, period === "today" ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Td>
                            <Td className="max-w-0 min-w-32 truncate">{r.cashier}</Td>
                            <Td className="text-ink-2">
                              {r.methods.map((m) => methodShort(t, m)).join(" + ")}
                              {r.fiscal && r.fiscal !== "SENT" && <StatusDot tone="warn"><span className="text-xs">{t("ofdWaits")}</span></StatusDot>}
                            </Td>
                            <Td num className={r.type === "REFUND" ? "text-bad" : undefined}>
                              {r.type === "REFUND" ? "−" : ""}
                              {formatMoney(r.total)}
                            </Td>
                          </Tr>
                        ))}
                      </tbody>
                    </Table>
                  </div>
                </Section>
                <Section title={t("byStaff")}>
                  <Bars rows={shares(d.staff).rows.map((s) => ({ name: s.name, sub: t("receiptsShort", { n: s.receipts }), value: s.revenue, share: s.share }))} />
                </Section>
              </div>
            </>
          )}
        </>
      )}

      <div className="grid gap-8 lg:grid-cols-3">
        <Section title={t("stock")} aside={isLoading ? "…" : t("positions", { n: products.length })}>
          {products.length === 0 ? (
            <p className="text-base text-ink-2">
              {t("noProducts")}{" "}
              <Link href="/stock" className="font-medium text-accent-ink underline-offset-4 hover:underline">
                {t("add")}
              </Link>
            </p>
          ) : (
            <ul className="flex flex-col">
              <li className="flex justify-between border-b border-line py-2.5">
                <span className="text-ink-2">{t("belowMin")}</span>
                <span className={low ? "num text-warn" : "num text-ink"}>{low}</span>
              </li>
              <li className="flex justify-between py-2.5">
                <span className="text-ink-2">{t("stockValue")}</span>
                <span className="num text-ink">{formatMoney(products.reduce((s, p) => s + p.price * Math.max(p.stock, 0), 0))}</span>
              </li>
            </ul>
          )}
        </Section>
        {products.length > 0 && <Attention products={products} recent={d?.recent ?? []} />}
      </div>
    </div>
  );
}

// мини-график под плиткой: просто линия по точкам, без осей
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / (max - min || 1)) * 26}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-2 h-7 w-full max-w-40" aria-hidden>
      <polyline points={`0,30 ${pts} 100,30`} fill="var(--accent-soft)" stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--accent-ink)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

// чек-лист для новой компании; когда всё сделано или скрыли — пропадает
const HIDE_KEY = "kassa.start.hidden";
function GettingStarted({ products }: { products: number }) {
  const { t } = useDashMsg();
  const { me, can } = useSession();
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window !== "undefined" && localStorage.getItem(HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<{ bin: string | null }>("/organization"), enabled: !hidden });
  const sales = useQuery({ queryKey: ["pos", "sales", "any"], queryFn: () => api<{ total: number }>("/pos/sales?period=all&page=1&limit=1"), enabled: !hidden, retry: false });
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api<unknown[]>("/staff"), enabled: !hidden && can("staff.view"), retry: false });
  if (hidden || !me?.membership?.isOwner || org.isLoading || sales.isLoading) return null;

  const steps = [
    { done: products > 0, title: t("next1.t"), text: t("next1.d"), href: "/stock" },
    { done: !!org.data?.bin, title: t("next2.t"), text: t("next2.d"), href: "/settings" },
    { done: (sales.data?.total ?? 0) > 0, title: t("next4.t"), text: t("next4.d"), href: "/pos" },
    { done: (staff.data?.length ?? 0) > 1, title: t("next3.t"), text: t("next3.d"), href: "/settings?tab=staff" },
  ];
  const n = steps.filter((s) => s.done).length;
  if (n === steps.length) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {}
  };

  return (
    <section className="rounded-lg border border-line bg-surface p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-md font-semibold text-ink">{t("startTitle")}</h2>
          <p className="text-sm text-ink-3">{t("startProgress", { n, m: steps.length })}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={hide}>
          {t("startHide")}
        </Button>
      </div>
      <div className="mb-4 h-1.5 rounded-full bg-sunken">
        <div className="h-1.5 rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(n / steps.length) * 100}%` }} />
      </div>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <li key={s.href}>
            <Link href={s.href} className={cn("flex h-full items-start gap-3 rounded-md border p-3 transition-colors duration-150", s.done ? "border-line bg-sunken/60" : "border-line-strong hover:border-accent-ink hover:bg-accent-soft/40")}>
              {s.done ? <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-ok" /> : <Circle size={20} className="mt-0.5 shrink-0 text-ink-3" />}
              <span className="min-w-0">
                <span className={cn("block text-base font-medium", s.done ? "text-ink-3 line-through" : "text-ink")}>{s.title}</span>
                <span className="block text-sm text-ink-3">{s.done ? t("done") : s.text}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

// что требует внимания: каждая строка ведёт туда, где это чинится
function Attention({ products, recent }: { products: { name: string; stock: number; min: number }[]; recent: { fiscal: string | null }[] }) {
  const { t } = useDashMsg();
  const out = products.filter((p) => p.stock <= 0);
  const low = products.filter((p) => p.stock > 0 && p.stock < p.min);
  const ofd = recent.filter((r) => r.fiscal && r.fiscal !== "SENT").length;
  const rows = [
    out.length && { tone: "bad" as const, text: t("outOfStock", { n: out.length }), meta: out.slice(0, 3).map((p) => p.name).join(", "), href: "/stock", cta: t("toReceipt") },
    low.length && { tone: "warn" as const, text: t("lowStock", { n: low.length }), meta: low.slice(0, 3).map((p) => p.name).join(", "), href: "/stock", cta: t("toReceipt") },
    ofd && { tone: "warn" as const, text: t("ofdPending", { n: ofd }), meta: "", href: "/sales", cta: t("toSales") },
  ].filter(Boolean) as { tone: "bad" | "warn"; text: string; meta: string; href: string; cta: string }[];

  return (
    <Section title={t("attention")} className="lg:col-span-2" aside={rows.length ? String(rows.length) : undefined}>
      {rows.length === 0 ? (
        <p className="flex items-center gap-2 text-base text-ink-2">
          <CheckCircle2 size={18} className="text-ok" />
          {t("allGood")}
        </p>
      ) : (
        <ul className="flex flex-col">
          {rows.map((r) => (
            <li key={r.text} className="border-b border-line last:border-0">
              <Link href={r.href} className="group flex items-center justify-between gap-3 py-3">
                <span className="min-w-0">
                  <StatusDot tone={r.tone}>
                    <span className="text-base text-ink">{r.text}</span>
                  </StatusDot>
                  {r.meta && <span className="mt-0.5 block truncate pl-4 text-sm text-ink-3">{r.meta}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-sm text-accent-ink group-hover:underline">
                  <span className="hidden sm:inline">{r.cta}</span>
                  <ChevronRight size={16} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function DemoDashboard() {
  const [period, setPeriod] = useState<Period>("today");
  const k = useMemo(() => kpis(period), [period]);
  const series = useMemo(() => revenueSeries(period), [period]);
  const hours = useMemo(() => hourlySeries(), []);
  const heat = useMemo(() => heatmapSeries(), []);
  const top = useMemo(() => topProducts(period), [period]);
  const peak = Math.max(...hours.map((h) => h.receipts));
  const { t, dateLocale } = useDashMsg();
  const vs = t(`vs.${period}`);
  const weekday = (i: number) => new Date(Date.UTC(2026, 10, 16 + i)).toLocaleDateString(dateLocale, { weekday: "short", timeZone: "UTC" });
  const heatPeak = useMemo(() => {
    const best = busiestCell(heat.cells);
    return best ? { day: dayShort(best.dow, dateLocale), hour: `${best.hour}:00` } : null;
  }, [heat, dateLocale]);
  const demoSeries = period === "week" ? series.map((s, i) => ({ ...s, label: weekday(i) })) : series;
  const demoDate = new Date(Date.UTC(2026, 10, 16)).toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const role = (r: string) => (r === "Кассир" ? t("roleCashier") : r === "Администратор" ? t("roleAdmin") : r);
  const PAY: Record<string, string> = { "Карта": t("m.CARD"), "Наличные": t("m.CASH") };

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader
        title={t("title")}
        sub={demoDate[0]!.toUpperCase() + demoDate.slice(1) + t("updatedNow")}
        actions={
          <>
            <Select defaultValue="all" aria-label={t("branch")} className="w-44">
              <option value="all">{t("allNetwork")}</option>
              {BRANCH_SALES.map((b) => (
                <option key={b.name}>{b.name}</option>
              ))}
            </Select>
            <Segmented
              value={period}
              onChange={setPeriod}
              options={[
                { value: "today", label: t("today") },
                { value: "week", label: t("week") },
                { value: "month", label: t("month") },
              ]}
            />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-y-6 border-y border-line-strong py-6 lg:grid-cols-4">
        <Stat label={t("revenue")} value={formatMoney(k.revenue.value)} delta={delta(k.revenue.delta)} deltaTone="ok" hint={vs} className="pr-4" />
        <Stat label={t("avg")} value={formatMoney(k.avg.value)} delta={delta(k.avg.delta)} deltaTone="ok" hint={vs} className="border-l border-line pl-4 sm:pl-6" />
        <Stat label={t("margin")} value={formatPercent(k.margin.ratio)} delta={delta(k.margin.delta)} deltaTone="bad" hint={formatMoneyShort(k.margin.value)} className="pr-4 lg:border-l lg:border-line lg:pl-6" />
        <Stat label={t("receipts")} value={formatNumber(k.receipts.value)} delta={delta(k.receipts.delta)} deltaTone="ok" hint={vs} className="border-l border-line pl-4 sm:pl-6" />
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section
          title={t("revenue")}
          className="lg:col-span-2"
          aside={
            <span className="flex items-center gap-4">
              <span className="flex items-center gap-2">
                <span className="h-0.5 w-4 bg-accent-ink" />
                {t("now")}
              </span>
              <span className="flex items-center gap-2">
                <span className="h-0 w-4 border-t border-dashed border-ink-3" />
                {t("previous")}
              </span>
            </span>
          }
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={demoSeries} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--line-strong)" }} tick={{ fill: "var(--ink-3)", fontSize: 12 }} interval="preserveStartEnd" minTickGap={16} />
                <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: "var(--ink-3)", fontSize: 12 }} tickFormatter={(v: number) => axisMoney(t, v)} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: "var(--line-strong)" }} />
                <Line dataKey="previous" stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="4 4" dot={false} isAnimationActive={false} />
                <Area dataKey="current" stroke="var(--accent-ink)" strokeWidth={2} fill="var(--accent-soft)" fillOpacity={0.7} dot={false} activeDot={{ r: 4, fill: "var(--accent-ink)", stroke: "var(--surface)", strokeWidth: 2 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title={t("byHour")} aside={t("peak", { h: 18 })}>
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

      <Section title={t("heatTitle")} aside={heatPeak ? t("heatPeak", { d: heatPeak.day, h: heatPeak.hour }) : undefined}>
        <ActivityHeatmap days={heat.days} cells={heat.cells} />
      </Section>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section
          title={t("top")}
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
                  <Th>{t("product")}</Th>
                  <Th align="right">{t("sold")}</Th>
                  <Th align="right">{t("revenue")}</Th>
                  <Th align="right">{t("margin")}</Th>
                </tr>
              </thead>
              <tbody>
                {top.map((p, i) => (
                  <Tr key={p.name}>
                    <Td className="tnum text-ink-3">{i + 1}</Td>
                    <Td className="max-w-0 min-w-40 truncate">{p.name}</Td>
                    <Td num>{formatNumber(p.qty)}</Td>
                    <Td num>{formatMoney(p.revenue)}</Td>
                    <Td num className="text-ink-2">
                      {formatPercent(p.margin)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Section>

        <div className="flex min-w-0 flex-col gap-8">
          <Section title={t("attention")} aside={String(ATTENTION.length)}>
            <ul className="flex flex-col">
              {ATTENTION.map((a, i) => (
                <li key={a.text} className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 last:border-0">
                  <StatusDot tone={a.tone}>
                    <span className="text-ink">{t(`att.${i as 0 | 1 | 2 | 3}`)}</span>
                  </StatusDot>
                  <span className="shrink-0 text-xs text-ink-3">{i === 0 ? a.meta : t(`attm.${i as 1 | 2 | 3}`)}</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title={t("byBranch")}>
            <ShareList rows={BRANCH_SALES} total={k.revenue.value} />
          </Section>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section title={t("byStaff")} className="lg:col-span-2">
          <ShareList rows={STAFF_SALES.map((s) => ({ ...s, role: role(s.role) }))} total={k.revenue.value} />
        </Section>
        <Section title={t("payments")}>
          <ShareList rows={PAYMENT_SHARES.map((p) => ({ ...p, name: PAY[p.name] ?? p.name }))} total={k.revenue.value} />
        </Section>
      </div>
    </div>
  );
}
