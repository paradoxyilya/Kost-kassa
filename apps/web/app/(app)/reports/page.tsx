"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, EmptyState, Field, Input, Select, Table, Th, Tr, Td, formatMoney, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { api } from "@/lib/api";
import { useAccMsg } from "@/lib/messages/accounting";
import { useMethodLabel, type PayMethod } from "@/lib/pos";

/** Дата «ГГГГ-ММ-ДД» по местному времени со сдвигом в днях. */
function localDay(shift: number) {
  const d = new Date(Date.now() + shift * 86400000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const GROUPS = ["products", "categories", "staff", "payments", "abc"] as const;

export default function ReportsPage() {
  const { can } = useSession(); const { demo } = useDemo(); const toast = useToast(); const { t } = useAccMsg(); const method = useMethodLabel();
  // Названия способов оплаты и «Без категории» приходят с сервера по-русски — подставляем на языке интерфейса.
  const rowName = (r: { id: string; name: string }) => (group === "payments" ? method(r.id as PayMethod) : group === "categories" && r.id === "none" ? t("rep.noCategory") : r.name);
  const [from, setFrom] = useState(localDay(-30)); const [to, setTo] = useState(localDay(0)); const [group, setGroup] = useState("products"); const [branchId, setBranch] = useState("");
  const enabled = !demo && can("reports.sales.view");
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<{ id: string; name: string }[]>("/branches"), enabled });
  // Границы дня — по местному времени (полночь в Казахстане), а не по UTC: иначе утренние продажи попадают во «вчера».
  const params = new URLSearchParams({ from: from ? new Date(`${from}T00:00:00`).toISOString() : "", to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86400000).toISOString() : "", group, ...(branchId ? { branchId } : {}) });
  const report = useQuery({ queryKey: ["reports", "sales", params.toString()], queryFn: () => api<{ rows: { id: string; name: string; quantity: number; revenue: number; margin: number | null; abc: string | null }[] }>(`/reports/sales?${params}`), enabled: enabled && !!from && !!to && from <= to });
  const download = async () => { try { const d = await api<{ filename: string; csv: string }>(`/reports/sales/export?${params}`); const url = URL.createObjectURL(new Blob([d.csv], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = d.filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } catch(e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("rep.exportFailed") }); } };
  if (!enabled) return <><PageHeader title={t("rep.title")} /><EmptyState title={demo ? t("demo") : t("noAccess")}>{demo ? t("rep.demo") : t("rep.noRight")}</EmptyState></>;
  return <div className="space-y-5"><PageHeader title={t("rep.title")} sub={t("rep.sub")} actions={can("reports.export") ? <Button disabled={!report.data || !!report.error} onClick={download}>{t("rep.csv")}</Button> : undefined} />
    <div className="flex flex-wrap gap-3"><Field label={t("from")}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field><Field label={t("to")}><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field><Field label={t("rep.group")}><Select value={group} onChange={e => setGroup(e.target.value)}>{GROUPS.map(v => <option key={v} value={v}>{t(`rep.g.${v}`)}</option>)}</Select></Field><Field label={t("branch")}><Select value={branchId} onChange={e => setBranch(e.target.value)}><option value="">{t("rep.allBranches")}</option>{branches.data?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field></div>
    {from > to && <p role="alert">{t("rep.badPeriod")}</p>}{report.isLoading && <p>{t("rep.loading")}</p>}{report.error && <p role="alert">{report.error.message}</p>}
    {report.data?.rows.length === 0 && <EmptyState title={t("rep.empty")}>{t("rep.emptyText")}</EmptyState>}
    <Table><thead><Tr><Th>{t("rep.name")}</Th><Th>{t("rep.qty")}</Th><Th>{t("rep.revenue")}</Th><Th>{t("rep.margin")}</Th>{group === "abc" && <Th>ABC</Th>}</Tr></thead><tbody>{report.data?.rows.map(r => <Tr key={r.id}><Td>{rowName(r)}</Td><Td>{r.quantity}</Td><Td>{formatMoney(r.revenue)}</Td><Td>{r.margin == null ? "—" : formatMoney(r.margin)}</Td>{group === "abc" && <Td>{r.abc}</Td>}</Tr>)}</tbody></Table>
    {group === "abc" && <p className="text-sm text-ink-3">{t("rep.abcNote")}</p>}
  </div>;
}
