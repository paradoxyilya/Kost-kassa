"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Building2, Lock, Unlock } from "lucide-react";
import { Button, EmptyState, IconButton, SearchInput, Select, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { ConfirmModal, errorText, fmtDate, OrgStatusBadge, Pagination, PLAN_LABEL, SUB_STATUS, TAX_REGIME_LABEL, type OrgStatus, type Paged } from "@/lib/admin";
import { api } from "@/lib/api";

interface OrgRow {
  id: string;
  name: string;
  bin: string | null;
  status: OrgStatus;
  statusReason: string | null;
  taxRegime: string | null;
  createdAt: string;
  subscription: { status: string; trialEndsAt: string | null; currentPeriodEnd: string | null; plan: { code: string; name: string } } | null;
  owner: { email: string; fullName: string } | null;
  employees: number;
  registers: number;
}

function useDebounced<T>(value: T, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function OrganizationsTable() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const qc = useQueryClient();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [status, setStatus] = useState(params.get("status") ?? "");
  const [plan, setPlan] = useState("");
  const [page, setPage] = useState(1);
  const [confirm, setConfirm] = useState<OrgRow | null>(null);
  const search = useDebounced(q);

  useEffect(() => setPage(1), [search, status, plan]);

  const query = new URLSearchParams({ page: String(page), pageSize: "20", ...(search ? { q: search } : {}), ...(status ? { status } : {}), ...(plan ? { plan } : {}) });
  const list = useQuery({ queryKey: ["admin", "orgs", query.toString()], queryFn: () => api<Paged<OrgRow>>(`/admin/organizations?${query}`), placeholderData: keepPreviousData });

  const setOrgStatus = useMutation({
    mutationFn: ({ id, next, reason }: { id: string; next: OrgStatus; reason?: string }) => api(`/admin/organizations/${id}/status`, { method: "PATCH", body: { status: next, reason: reason || undefined } }),
    onSuccess: (_, v) => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      toast({ tone: "ok", title: v.next === "BLOCKED" ? "Компания заблокирована" : "Компания активна" });
      setConfirm(null);
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось", description: errorText(e) }),
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Компании" sub={list.data ? `${list.data.total} найдено` : " "} />

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название, БИН / ИИН или почта" className="w-full sm:w-80" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Статус" className="w-full sm:w-44">
          <option value="">Все статусы</option>
          <option value="ACTIVE">Активные</option>
          <option value="PENDING">На модерации</option>
          <option value="BLOCKED">Заблокированные</option>
        </Select>
        <Select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Тариф" className="w-full sm:w-44">
          <option value="">Все тарифы</option>
          {Object.entries(PLAN_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </div>

      {list.isError ? (
        <EmptyState title="Не получилось загрузить" action={<Button onClick={() => void list.refetch()}>Повторить</Button>}>
          {errorText(list.error)}
        </EmptyState>
      ) : !list.data ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<Building2 size={24} />} title="Компаний не найдено">
          Проверьте написание или уберите фильтры.
        </EmptyState>
      ) : (
        <div>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Компания</Th>
                  <Th>БИН / ИИН</Th>
                  <Th>Владелец</Th>
                  <Th>Тариф</Th>
                  <Th align="right">Касс</Th>
                  <Th align="right">Сотр.</Th>
                  <Th>Статус</Th>
                  <Th>Создана</Th>
                  <Th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((o) => (
                  <Tr key={o.id} interactive onClick={() => router.push(`/admin/organizations/${o.id}`)}>
                    <Td className="max-w-64">
                      <Link href={`/admin/organizations/${o.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-ink hover:underline">
                        {o.name}
                      </Link>
                      <span className="block text-xs text-ink-3">{o.taxRegime ? TAX_REGIME_LABEL[o.taxRegime] : "режим не указан"}</span>
                    </Td>
                    <Td className="code text-ink-2">{o.bin ?? "—"}</Td>
                    <Td className="max-w-52">
                      <span className="block truncate text-ink">{o.owner?.fullName || "—"}</span>
                      <span className="block truncate text-xs text-ink-3">{o.owner?.email}</span>
                    </Td>
                    <Td>
                      <span className="block text-ink">{o.subscription ? PLAN_LABEL[o.subscription.plan.code] : "—"}</span>
                      <span className="block text-xs text-ink-3">{o.subscription ? `${SUB_STATUS[o.subscription.status] ?? o.subscription.status} до ${fmtDate(o.subscription.trialEndsAt ?? o.subscription.currentPeriodEnd)}` : ""}</span>
                    </Td>
                    <Td num>{o.registers}</Td>
                    <Td num>{o.employees}</Td>
                    <Td title={o.statusReason ?? undefined}>
                      <OrgStatusBadge status={o.status} />
                    </Td>
                    <Td className="text-ink-2">{fmtDate(o.createdAt)}</Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      {o.status === "BLOCKED" ? (
                        <IconButton label="Разблокировать" onClick={() => setConfirm(o)}>
                          <Unlock size={16} />
                        </IconButton>
                      ) : (
                        <IconButton label="Заблокировать" onClick={() => setConfirm(o)}>
                          <Lock size={16} />
                        </IconButton>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </div>
      )}

      <ConfirmModal
        open={!!confirm}
        title={confirm?.status === "BLOCKED" ? "Разблокировать компанию?" : "Заблокировать компанию?"}
        description={
          confirm?.status === "BLOCKED" ? (
            <>
              Сотрудники «{confirm?.name}» снова получат доступ к кассе и данным.
            </>
          ) : (
            <>
              Сотрудники «{confirm?.name}» сразу потеряют доступ к кассе и данным компании. Данные не удаляются, блокировку можно снять.
            </>
          )
        }
        confirmLabel={confirm?.status === "BLOCKED" ? "Разблокировать" : "Заблокировать"}
        danger={confirm?.status !== "BLOCKED"}
        withReason={confirm?.status !== "BLOCKED"}
        busy={setOrgStatus.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={(reason) => confirm && setOrgStatus.mutate({ id: confirm.id, next: confirm.status === "BLOCKED" ? "ACTIVE" : "BLOCKED", reason })}
      />
    </div>
  );
}

export default function AdminOrganizationsPage() {
  return (
    <Suspense>
      <OrganizationsTable />
    </Suspense>
  );
}
