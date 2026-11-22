"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, ChevronDown, History, Users } from "lucide-react";
import { Button, cn, EmptyState, formatMoney, Input, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { parseTenge } from "@/lib/pos";
import { actionLabel } from "@/lib/audit-labels";
import { useAccMsg } from "@/lib/messages/accounting";

type Member = { id: string; user: { fullName: string; email: string }; baseSalary: number; salesPercentBp: number };
type Run = { id: string; periodStart: string; total: number; items: { id: string; baseAmount: number; salesBonus: number; total: number; membership: { user: { fullName: string; email: string } } }[] };
type Log = { id: string; action: string; actor: string; createdAt: string };

const who = (u: { fullName: string; email: string }) => u.fullName || u.email;
const pct = (bp: number) => String(bp / 100).replace(".", ",");

export default function StaffPage() {
  const { can } = useSession();
  const { demo } = useDemo();
  const qc = useQueryClient();
  const toast = useToast();
  const { t, locale, dateLocale } = useAccMsg();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState("");
  const [openRun, setOpenRun] = useState<string | null>(null);
  const canPay = can("staff.payroll.manage");

  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api<Member[]>("/staff"), enabled: !demo && can("staff.view") });
  const logs = useQuery({ queryKey: ["audit", cursor], queryFn: () => api<{ items: Log[]; nextCursor: string | null }>(`/audit-log${cursor ? `?cursor=${cursor}` : ""}`), enabled: !demo && can("staff.audit.view") });
  const payroll = useQuery({ queryKey: ["payroll"], queryFn: () => api<Run[]>("/payroll"), enabled: !demo && canPay });

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["payroll"] });
      await qc.invalidateQueries({ queryKey: ["staff"] });
      if (ok) toast({ tone: "ok", title: ok });
    } catch (e) {
      toast({ tone: "bad", title: e instanceof ApiError ? e.message : t("error") });
    } finally {
      setBusy(false);
    }
  };

  if (demo)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("staff.title")} />
        <EmptyState icon={<Users size={24} />} title={t("demo")}>
          {t("staff.demo")}
        </EmptyState>
      </div>
    );

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader
        title={t("staff.title")}
        actions={
          <Link href="/settings?tab=staff" className="inline-flex h-10 items-center rounded-md border border-line-strong bg-surface px-4 text-base text-ink hover:bg-sunken">
            {t("staff.invites")}
          </Link>
        }
      />

      {/* оклады и проценты */}
      <Section title={t("staff.salaries")}>
        {staff.isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : staff.error ? (
          <p role="alert" className="text-bad">
            {staff.error instanceof ApiError ? staff.error.message : t("error")}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {staff.data?.map((m) => (
              <SalaryRow key={m.id} member={m} canEdit={canPay} busy={busy} save={(base, p) => run(() => api(`/payroll/staff/${m.id}`, { method: "PATCH", body: { baseSalary: parseTenge(base), salesPercentBp: Math.round(Number(p.replace(",", ".")) * 100) } }), t("saved"))} />
            ))}
          </ul>
        )}
      </Section>

      {/* расчёт зарплаты */}
      {canPay && (
        <Section title={t("staff.payroll")}>
          <p className="mb-4 max-w-[70ch] text-sm text-ink-2">{t("staff.payrollText")}</p>
          <div className="mb-6 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">{t("staff.month")}</span>
              <Input type="month" className="w-44" value={month} onChange={(e) => setMonth(e.target.value)} />
            </label>
            <Button variant="primary" icon={<Calculator size={16} />} disabled={busy || !month} onClick={() => void run(() => api("/payroll", { body: { month } }), t("saved"))}>
              {t("staff.calc")}
            </Button>
          </div>
          <h3 className="mb-2 text-sm font-semibold text-ink">{t("staff.runs")}</h3>
          {payroll.error && (
            <p role="alert" className="text-bad">
              {payroll.error instanceof ApiError ? payroll.error.message : t("error")}
            </p>
          )}
          {payroll.data?.length === 0 && <p className="text-sm text-ink-3">{t("staff.noRuns")}</p>}
          <ul className="flex flex-col divide-y divide-line border-y border-line">
            {payroll.data?.map((p) => {
              const open = openRun === p.id;
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => setOpenRun(open ? null : p.id)} className="flex w-full items-center justify-between gap-3 py-3 text-left">
                    <span className="flex items-center gap-2 text-base text-ink">
                      <ChevronDown size={16} className={cn("text-ink-3 transition-transform", open && "rotate-180")} />
                      {new Date(p.periodStart).toLocaleDateString(dateLocale, { month: "long", year: "numeric", timeZone: "UTC" })}
                    </span>
                    <span className="num font-medium text-ink">{formatMoney(p.total)}</span>
                  </button>
                  {open && (
                    <div className="pb-4">
                      <Table>
                        <thead>
                          <tr>
                            <Th>{t("staff.employee")}</Th>
                            <Th align="right">{t("staff.base")}</Th>
                            <Th align="right">{t("staff.bonus")}</Th>
                            <Th align="right">{t("staff.toPay")}</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {p.items.map((i) => (
                            <Tr key={i.id}>
                              <Td>{who(i.membership.user)}</Td>
                              <Td num className="text-ink-2">{formatMoney(i.baseAmount)}</Td>
                              <Td num className="text-ink-2">{formatMoney(i.salesBonus)}</Td>
                              <Td num className="font-medium">{formatMoney(i.total)}</Td>
                            </Tr>
                          ))}
                        </tbody>
                      </Table>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {/* журнал */}
      {can("staff.audit.view") && (
        <Section title={t("staff.log")} aside={<History size={16} className="text-ink-3" />}>
          {logs.error && (
            <p role="alert" className="text-bad">
              {logs.error instanceof ApiError ? logs.error.message : t("error")}
            </p>
          )}
          {logs.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <ul className="flex flex-col divide-y divide-line border-y border-line">
              {logs.data?.items.map((l) => (
                <li key={l.id} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                  <span className="tnum shrink-0 text-sm text-ink-3 sm:w-40">{new Date(l.createdAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                  <span className="min-w-0 flex-1 text-base text-ink" title={l.action}>
                    {actionLabel(l.action, locale)}
                  </span>
                  <span className="shrink-0 truncate text-sm text-ink-2 sm:max-w-56">{l.actor}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex gap-2">
            <Button variant="ghost" disabled={!cursor} onClick={() => setCursor("")}>
              {t("staff.toStart")}
            </Button>
            <Button disabled={!logs.data?.nextCursor} onClick={() => setCursor(logs.data!.nextCursor!)}>
              {t("staff.earlier")}
            </Button>
          </div>
        </Section>
      )}
    </div>
  );
}

function SalaryRow({ member: m, canEdit, busy, save }: { member: Member; canEdit: boolean; busy: boolean; save: (base: string, pct: string) => void }) {
  const { t } = useAccMsg();
  const [base, setBase] = useState(String(m.baseSalary / 100));
  const [p, setP] = useState(pct(m.salesPercentBp));
  const changed = base !== String(m.baseSalary / 100) || p !== pct(m.salesPercentBp);
  return (
    <li className="grid gap-3 py-3 sm:grid-cols-[1fr_10rem_8rem_auto] sm:items-end">
      <span className="min-w-0 self-center">
        <span className="block truncate text-base text-ink">{who(m.user)}</span>
        {m.user.fullName && <span className="block truncate text-xs text-ink-3">{m.user.email}</span>}
      </span>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-ink-3">{t("staff.salary")}</span>
        <Input numeric inputMode="decimal" disabled={!canEdit} value={base} onChange={(e) => setBase(e.target.value.replace(/[^\d.,\s]/g, ""))} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs text-ink-3">{t("staff.percent")}, %</span>
        <Input numeric inputMode="decimal" disabled={!canEdit} value={p} onChange={(e) => setP(e.target.value.replace(/[^\d.,]/g, ""))} />
      </label>
      {canEdit && (
        <Button variant={changed ? "primary" : "secondary"} disabled={busy || !changed} onClick={() => save(base, p)}>
          {t("save")}
        </Button>
      )}
    </li>
  );
}
