"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, CheckCircle2, CreditCard, Lock, Unlock } from "lucide-react";
import { Badge, Button, EmptyState, Field, formatMoney, Input, Modal, Segmented, Select, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { ConfirmModal, errorText, fmtDate, OrgStatusBadge, PLAN_LABEL, SUB_STATUS, TAX_REGIME_LABEL, type OrgStatus } from "@/lib/admin";
import { api } from "@/lib/api";

interface Details {
  organization: {
    id: string;
    name: string;
    legalName: string | null;
    legalForm: string;
    bin: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    taxRegime: string | null;
    okedCode: string | null;
    isVatPayer: boolean;
    vatSeries: string | null;
    vatNumber: string | null;
    vatRateBp: number;
    status: OrgStatus;
    statusReason: string | null;
    statusChangedAt: string | null;
    createdAt: string;
  };
  subscription: { status: string; plan: { code: string; name: string }; trialEndsAt: string | null; currentPeriodEnd: string | null } | null;
  effectivePlan: { code: string; name: string; status: string; trialDaysLeft: number | null };
  usage: { employees: number; registers: number; branches: number };
  registers: { id: string; name: string; isActive: boolean; ofdProvider: string; registrationNumber: string | null; serialNumber: string | null; branch: { name: string }; lastShift: { number: number; status: string; openedAt: string; closedAt: string | null } | null }[];
  members: { id: string; isOwner: boolean; status: string; position: string | null; role: { id: string; name: string }; user: { id: string; email: string; fullName: string; phone: string | null; blockedAt: string | null; lastLoginAt: string | null } }[];
  roles: { id: string; name: string; isSystem: boolean }[];
  shifts: { id: string; number: number; status: string; openedAt: string; closedAt: string | null; register: { name: string }; openedBy: { user: { fullName: string; email: string } } }[];
  sales: { id: string; number: string | null; type: string; total: number; completedAt: string; register: { name: string }; fiscalReceipt: { status: string } | null }[];
  today: { receipts: number; revenue: number };
  audit: { id: string; action: string; entityType: string; createdAt: string; ip: string | null }[];
  adminActions: { id: string; action: string; reason: string | null; createdAt: string; admin: { email: string } }[];
}

const LEGAL_FORM: Record<string, string> = { TOO: "ТОО", IP: "ИП", OTHER: "Другое" };
const OFD: Record<string, string> = { MOCK: "Тестовый ОФД", TRANSTELECOM: "Транстелеком", KAZAKHTELECOM: "Казахтелеком", JUSAN_MOBILE: "Jusan Mobile" };

function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl>
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[150px_1fr] gap-4 border-b border-line py-2.5 last:border-0">
          <dt className="text-ink-2">{k}</dt>
          <dd className="min-w-0 break-words text-ink">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function PlanModal({ open, onClose, orgId, current }: { open: boolean; onClose: () => void; orgId: string; current: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [plan, setPlan] = useState(current);
  const [mode, setMode] = useState<"paid" | "trial">("paid");
  const [months, setMonths] = useState("12");
  const [days, setDays] = useState("14");
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/admin/organizations/${orgId}/plan`, {
        method: "PATCH",
        body: { plan, ...(plan === "FREE" ? {} : mode === "paid" ? { months: Number(months) } : { trialDays: Number(days) }), reason: reason.trim() || undefined },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      toast({ tone: "ok", title: "Тариф изменён" });
      onClose();
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось", description: errorText(e) }),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Смена тарифа"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Сохраняем…" : "Сохранить"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Тариф">
          <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
            {Object.entries(PLAN_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        {plan !== "FREE" && (
          <>
            <Segmented
              block
              value={mode}
              onChange={setMode}
              options={[
                { value: "paid", label: "Оплаченный период" },
                { value: "trial", label: "Пробный период" },
              ]}
            />
            {mode === "paid" ? (
              <Field label="Месяцев" hint="Подписка станет активной с сегодняшнего дня">
                <Input numeric inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, "").slice(0, 2))} />
              </Field>
            ) : (
              <Field label="Дней пробного периода" hint="С сегодняшнего дня">
                <Input numeric inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 3))} />
              </Field>
            )}
          </>
        )}
        <Field label="Комментарий" optional hint="Например, номер счёта — попадёт в журнал">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Modal>
  );
}

export default function AdminOrganizationPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "org", id], queryFn: () => api<Details>(`/admin/organizations/${id}`) });
  const [confirm, setConfirm] = useState<OrgStatus | null>(null);
  const [planOpen, setPlanOpen] = useState(false);

  const status = useMutation({
    mutationFn: ({ next, reason }: { next: OrgStatus; reason?: string }) => api(`/admin/organizations/${id}/status`, { method: "PATCH", body: { status: next, reason: reason || undefined } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      setConfirm(null);
      toast({ tone: "ok", title: "Статус изменён" });
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось", description: errorText(e) }),
  });

  const role = useMutation({
    mutationFn: ({ membershipId, roleId }: { membershipId: string; roleId: string }) => api(`/admin/memberships/${membershipId}/role`, { method: "PATCH", body: { roleId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "org", id] });
      toast({ tone: "ok", title: "Роль изменена" });
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось", description: errorText(e) }),
  });

  if (q.isError) {
    return (
      <EmptyState title="Компания не найдена" action={<Link href="/admin/organizations" className="text-accent-ink hover:underline">К списку компаний</Link>}>
        {errorText(q.error)}
      </EmptyState>
    );
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  const d = q.data;
  const o = d.organization;
  const sub = d.subscription;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div>
        <Link href="/admin/organizations" className="-ml-1 mb-3 inline-flex items-center gap-2 text-base text-ink-2 hover:text-ink">
          <ArrowLeft size={16} />
          Компании
        </Link>
        <PageHeader
          title={o.name}
          sub={`${LEGAL_FORM[o.legalForm] ?? ""} · БИН/ИИН ${o.bin ?? "не указан"} · с ${fmtDate(o.createdAt)}`}
          actions={
            <>
              <OrgStatusBadge status={o.status} />
              {o.status === "PENDING" && (
                <Button icon={<CheckCircle2 size={16} />} onClick={() => status.mutate({ next: "ACTIVE" })} disabled={status.isPending}>
                  Одобрить
                </Button>
              )}
              <Button icon={<CreditCard size={16} />} onClick={() => setPlanOpen(true)}>
                Тариф
              </Button>
              {o.status === "BLOCKED" ? (
                <Button icon={<Unlock size={16} />} onClick={() => setConfirm("ACTIVE")}>
                  Разблокировать
                </Button>
              ) : (
                <Button variant="danger" icon={<Lock size={16} />} onClick={() => setConfirm("BLOCKED")}>
                  Заблокировать
                </Button>
              )}
            </>
          }
        />
        {o.status !== "ACTIVE" && o.statusReason && (
          <p className="mt-3 border-l-2 border-bad pl-3 text-base text-ink-2">
            Причина: {o.statusReason} · {fmtDate(o.statusChangedAt, true)}
          </p>
        )}
      </div>

      <div className="grid gap-8 lg:grid-cols-3">
        <Section title="Реквизиты" className="lg:col-span-2">
          <Dl
            rows={[
              ["Юр. наименование", o.legalName ?? o.name],
              ["БИН / ИИН", o.bin ? <span className="code">{o.bin}</span> : null],
              ["Юр. адрес", o.address],
              ["Налоговый режим", o.taxRegime ? TAX_REGIME_LABEL[o.taxRegime] : null],
              ["ОКЭД", o.okedCode],
              ["НДС", o.isVatPayer ? `плательщик · свидетельство ${o.vatSeries ?? "—"} № ${o.vatNumber ?? "—"} · ${o.vatRateBp / 100} %` : "не плательщик"],
              ["Телефон", o.phone],
              ["Почта", o.email],
            ]}
          />
        </Section>
        <Section title="Тариф и использование">
          <Dl
            rows={[
              ["Тариф", `${d.effectivePlan.name}${d.effectivePlan.trialDaysLeft ? ` · пробный, ${d.effectivePlan.trialDaysLeft} дн.` : ""}`],
              ["Подписка", sub ? `${PLAN_LABEL[sub.plan.code]} · ${SUB_STATUS[sub.status] ?? sub.status}` : "—"],
              ["Действует до", sub ? fmtDate(sub.trialEndsAt ?? sub.currentPeriodEnd) : "—"],
              ["Сотрудники", d.usage.employees],
              ["Кассы", d.usage.registers],
              ["Филиалы", d.usage.branches],
              ["Чеков за сутки", `${d.today.receipts} · ${formatMoney(d.today.revenue)}`],
            ]}
          />
        </Section>
      </div>

      <Section title="Кассы" aside={String(d.registers.length)}>
        {d.registers.length === 0 ? (
          <p className="text-base text-ink-2">Касс нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Касса</Th>
                  <Th>Филиал</Th>
                  <Th>ОФД</Th>
                  <Th>РНМ / заводской №</Th>
                  <Th>Последняя смена</Th>
                  <Th>Статус</Th>
                </tr>
              </thead>
              <tbody>
                {d.registers.map((r) => (
                  <Tr key={r.id}>
                    <Td className="font-medium">{r.name}</Td>
                    <Td className="text-ink-2">{r.branch.name}</Td>
                    <Td>{OFD[r.ofdProvider] ?? r.ofdProvider}</Td>
                    <Td className="code text-ink-2">
                      {r.registrationNumber ?? "—"} / {r.serialNumber ?? "—"}
                    </Td>
                    <Td className="text-ink-2">{r.lastShift ? `№ ${r.lastShift.number} · ${r.lastShift.status === "OPEN" ? "открыта" : "закрыта"} ${fmtDate(r.lastShift.openedAt, true)}` : "смен не было"}</Td>
                    <Td>{r.isActive ? <Badge tone="ok">Активна</Badge> : <Badge>Отключена</Badge>}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Section>

      <Section title="Сотрудники" aside={String(d.members.length)}>
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>Сотрудник</Th>
                <Th>Телефон</Th>
                <Th>Роль</Th>
                <Th>Статус</Th>
                <Th>Последний вход</Th>
              </tr>
            </thead>
            <tbody>
              {d.members.map((m) => (
                <Tr key={m.id}>
                  <Td>
                    <span className="block text-ink">{m.user.fullName || "—"}</span>
                    <span className="block text-xs text-ink-3">{m.user.email}</span>
                  </Td>
                  <Td className="text-ink-2">{m.user.phone ?? "—"}</Td>
                  <Td>
                    {m.isOwner ? (
                      <Badge tone="accent">Владелец</Badge>
                    ) : (
                      <Select aria-label={`Роль ${m.user.email}`} value={m.role.id} disabled={role.isPending} onChange={(e) => role.mutate({ membershipId: m.id, roleId: e.target.value })} className="h-9 w-44">
                        {d.roles
                          .filter((r) => r.name !== "Владелец")
                          .map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                      </Select>
                    )}
                  </Td>
                  <Td>{m.user.blockedAt ? <Badge tone="bad">Заблокирован</Badge> : m.status === "INVITED" ? <Badge tone="warn">Приглашён</Badge> : m.status === "SUSPENDED" ? <Badge>Приостановлен</Badge> : <Badge tone="ok">Активен</Badge>}</Td>
                  <Td className="text-ink-2">{fmtDate(m.user.lastLoginAt, true)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Section>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Последние смены">
          {d.shifts.length === 0 ? (
            <p className="text-base text-ink-2">Смен ещё не было.</p>
          ) : (
            <ul>
              {d.shifts.map((s) => (
                <li key={s.id} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
                  <span>
                    {s.register.name} · смена № {s.number} <span className="text-ink-3">· {s.openedBy.user.fullName || s.openedBy.user.email}</span>
                  </span>
                  <span className="shrink-0 text-ink-2">{s.status === "OPEN" ? "открыта" : fmtDate(s.closedAt, true)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Последние чеки">
          {d.sales.length === 0 ? (
            <p className="text-base text-ink-2">Чеков ещё не было.</p>
          ) : (
            <ul>
              {d.sales.map((s) => (
                <li key={s.id} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
                  <span>
                    {s.type === "REFUND" ? "Возврат" : "Чек"} № {s.number} <span className="text-ink-3">· {s.register.name} · ОФД: {s.fiscalReceipt?.status ?? "—"}</span>
                  </span>
                  <span className="num shrink-0">{formatMoney(s.total)}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Действия администраторов платформы">
          {d.adminActions.length === 0 ? (
            <p className="text-base text-ink-2">Пока ничего.</p>
          ) : (
            <ul>
              {d.adminActions.map((a) => (
                <li key={a.id} className="border-b border-line py-2.5 last:border-0">
                  <span className="code text-sm text-ink">{a.action}</span>
                  <span className="block text-xs text-ink-3">
                    {a.admin.email} · {fmtDate(a.createdAt, true)}
                    {a.reason ? ` · ${a.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Журнал компании">
          <ul>
            {d.audit.map((a) => (
              <li key={a.id} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
                <span className="code text-sm text-ink">{a.action}</span>
                <span className="shrink-0 text-xs text-ink-3">
                  {fmtDate(a.createdAt, true)}
                  {a.ip ? ` · ${a.ip}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <ConfirmModal
        open={!!confirm}
        title={confirm === "BLOCKED" ? "Заблокировать компанию?" : "Разблокировать компанию?"}
        description={confirm === "BLOCKED" ? "Сотрудники сразу потеряют доступ к кассе и данным компании. Данные не удаляются." : "Сотрудники снова получат доступ к кассе и данным."}
        confirmLabel={confirm === "BLOCKED" ? "Заблокировать" : "Разблокировать"}
        danger={confirm === "BLOCKED"}
        withReason={confirm === "BLOCKED"}
        busy={status.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={(reason) => confirm && status.mutate({ next: confirm, reason })}
      />
      {planOpen && <PlanModal open={planOpen} onClose={() => setPlanOpen(false)} orgId={o.id} current={sub?.plan.code ?? "FREE"} />}
    </div>
  );
}
