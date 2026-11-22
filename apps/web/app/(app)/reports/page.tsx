"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BarChart3, Download } from "lucide-react";
import { Badge, Button, cn, EmptyState, formatMoney, formatNumber, Input, Segmented, Select, Skeleton, Stat, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { api, ApiError } from "@/lib/api";
import { useAccMsg } from "@/lib/messages/accounting";
import { useMethodLabel, type PayMethod } from "@/lib/pos";

// дата "ГГГГ-ММ-ДД" по местному времени со сдвигом в днях
function localDay(shift: number) {
  const d = new Date(Date.now() + shift * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const monthStart = () => `${localDay(0).slice(0, 8)}01`;

const GROUPS = ["products", "categories", "staff", "payments", "abc"] as const;
type Group = (typeof GROUPS)[number];
type Period = "7" | "30" | "90" | "month" | "custom";
type ReportRow = { id: string; name: string; quantity: number; revenue: number; margin: number | null; abc: string | null };
const ABC_TONE = { A: "ok", B: "warn", C: "neutral" } as const;

export default function ReportsPage() {
  const { can } = useSession();
  const { demo } = useDemo();
  const toast = useToast();
  const { t } = useAccMsg();
  const method = useMethodLabel();
  const [period, setPeriod] = useState<Period>("30");
  const [from, setFrom] = useState(localDay(-29));
  const [to, setTo] = useState(localDay(0));
  const [group, setGroup] = useState<Group>("products");
  const [branchId, setBranch] = useState("");
  const enabled = !demo && can("reports.sales.view");

  const pick = (p: Period) => {
    setPeriod(p);
    if (p === "month") (setFrom(monthStart()), setTo(localDay(0)));
    else if (p !== "custom") (setFrom(localDay(-(Number(p) - 1))), setTo(localDay(0)));
  };
  // способы оплаты и "Без категории" сервер шлёт по-русски, переводим тут
  const rowName = (r: { id: string; name: string }) => (group === "payments" ? method(r.id as PayMethod) : group === "categories" && r.id === "none" ? t("rep.noCategory") : r.name);

  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<{ id: string; name: string }[]>("/branches"), enabled });
  // границы дня по нашему времени, а не UTC, а то утренние продажи уезжают во "вчера"
  const params = new URLSearchParams({ from: from ? new Date(`${from}T00:00:00`).toISOString() : "", to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86400000).toISOString() : "", group, ...(branchId ? { branchId } : {}) });
  const report = useQuery({ queryKey: ["reports", "sales", params.toString()], queryFn: () => api<{ rows: ReportRow[] }>(`/reports/sales?${params}`), enabled: enabled && !!from && !!to && from <= to, placeholderData: keepPreviousData });

  const download = async () => {
    try {
      const d = await api<{ filename: string; csv: string }>(`/reports/sales/export?${params}`);
      const url = URL.createObjectURL(new Blob([d.csv], { type: "text/csv;charset=utf-8" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = d.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast({ tone: "bad", title: e instanceof ApiError ? e.message : t("rep.exportFailed") });
    }
  };

  if (!enabled)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("rep.title")} />
        <EmptyState icon={<BarChart3 size={24} />} title={demo ? t("demo") : t("noAccess")}>
          {demo ? t("rep.demo") : t("rep.noRight")}
        </EmptyState>
      </div>
    );

  const rows = report.data?.rows ?? [];
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  const hasMargin = rows.some((r) => r.margin != null);
  const margin = rows.reduce((s, r) => s + (r.margin ?? 0), 0);
  const maxRevenue = Math.max(1, ...rows.map((r) => r.revenue));

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("rep.title")}
        sub={t("rep.sub")}
        actions={
          can("reports.export") ? (
            <Button icon={<Download size={16} />} disabled={!rows.length || !!report.error} onClick={() => void download()}>
              {t("rep.csv")}
            </Button>
          ) : undefined
        }
      />

      <Tabs value={group} onChange={setGroup} items={GROUPS.map((v) => ({ value: v, label: t(`rep.g.${v}`) }))} />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          value={period}
          onChange={pick}
          options={[
            { value: "7", label: t("rep.p7") },
            { value: "30", label: t("rep.p30") },
            { value: "90", label: t("rep.p90") },
            { value: "month", label: t("rep.pMonth") },
          ]}
        />
        <div className="flex items-center gap-2">
          <Input aria-label={t("from")} type="date" className="w-40" value={from} onChange={(e) => (setFrom(e.target.value), setPeriod("custom"))} />
          <span className="text-ink-3">—</span>
          <Input aria-label={t("to")} type="date" className="w-40" value={to} onChange={(e) => (setTo(e.target.value), setPeriod("custom"))} />
        </div>
        {(branches.data?.length ?? 0) > 1 && (
          <Select aria-label={t("branch")} className="w-full sm:w-52" value={branchId} onChange={(e) => setBranch(e.target.value)}>
            <option value="">{t("rep.allBranches")}</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
      </div>
      {from > to && (
        <p role="alert" className="text-bad">
          {t("rep.badPeriod")}
        </p>
      )}

      <div className="grid grid-cols-2 gap-y-6 border-y border-line py-5 sm:grid-cols-3">
        <Stat label={t("rep.totalRevenue")} value={<span className="num">{formatMoney(revenue)}</span>} />
        <Stat label={t("rep.totalMargin")} value={<span className="num">{hasMargin ? formatMoney(margin) : "—"}</span>} className="border-l border-line pl-4 sm:pl-6" />
        <Stat label={t("rep.rows")} value={<span className="num">{formatNumber(rows.length)}</span>} className="sm:border-l sm:border-line sm:pl-6" />
      </div>

      {report.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : report.error ? (
        <EmptyState title={t("error")} action={<Button onClick={() => void report.refetch()}>{t("retry")}</Button>}>
          {report.error instanceof ApiError ? report.error.message : ""}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState icon={<BarChart3 size={24} />} title={t("rep.empty")}>
          {t("rep.emptyText")}
        </EmptyState>
      ) : (
        <>
          <div className={cn("hidden md:block", report.isFetching && "opacity-60")}>
            <Table>
              <thead>
                <tr>
                  <Th>{t("rep.name")}</Th>
                  {group === "abc" && <Th>ABC</Th>}
                  <Th align="right">{t("rep.qty")}</Th>
                  <Th align="right">{t("rep.revenue")}</Th>
                  {hasMargin && <Th align="right">{t("rep.margin")}</Th>}
                  <Th className="w-40">{t("rep.share")}</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Tr key={r.id}>
                    <Td className="max-w-0 min-w-56 truncate text-ink">{rowName(r)}</Td>
                    {group === "abc" && <Td>{r.abc && <Badge tone={ABC_TONE[r.abc as keyof typeof ABC_TONE] ?? "neutral"}>{r.abc}</Badge>}</Td>}
                    <Td num className="text-ink-2">{formatNumber(r.quantity)}</Td>
                    <Td num className="font-medium">{formatMoney(r.revenue)}</Td>
                    {hasMargin && <Td num className={cn("text-ink-2", (r.margin ?? 0) < 0 && "text-bad")}>{r.margin == null ? "—" : formatMoney(r.margin)}</Td>}
                    <Td>
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 rounded-full bg-sunken">
                          <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(0, (r.revenue / maxRevenue) * 100)}%` }} />
                        </span>
                        <span className="tnum w-10 text-right text-xs text-ink-3">{revenue > 0 ? Math.round((r.revenue / revenue) * 100) : 0}%</span>
                      </span>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="flex flex-col border-t border-line md:hidden">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-col gap-1.5 border-b border-line py-3">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 truncate text-base text-ink">
                    {group === "abc" && r.abc && <Badge tone={ABC_TONE[r.abc as keyof typeof ABC_TONE] ?? "neutral"} className="mr-2">{r.abc}</Badge>}
                    {rowName(r)}
                  </span>
                  <span className="num shrink-0 text-base font-medium">{formatMoney(r.revenue)}</span>
                </span>
                <span className="h-1 rounded-full bg-sunken">
                  <span className="block h-1 rounded-full bg-accent" style={{ width: `${Math.max(0, (r.revenue / maxRevenue) * 100)}%` }} />
                </span>
                <span className="flex justify-between text-xs text-ink-3">
                  <span className="tnum">{formatNumber(r.quantity)}</span>
                  {r.margin != null && <span className="num">{t("rep.margin")}: {formatMoney(r.margin)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {group === "abc" && <p className="text-sm text-ink-3">{t("rep.abcNote")}</p>}
    </div>
  );
}
