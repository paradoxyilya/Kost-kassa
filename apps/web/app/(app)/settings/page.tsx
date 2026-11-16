"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import QRCode from "qrcode";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { Lock, Plus, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { inviteStaffSchema, PERMISSION_GROUPS, PLANS, type InviteStaffInput, type PermissionCode } from "@kassa/shared";
import { Badge, Button, Checkbox, cn, EmptyState, Field, formatMoney, Input, Modal, Select, Skeleton, Switch, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";

type Tab = "company" | "staff" | "roles" | "security" | "plan";

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Что-то пошло не так. Попробуйте ещё раз.");

function Rows({ n = 4 }: { n?: number }) {
  return (
    <div className="flex flex-col gap-4 py-2" aria-busy="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-6 border-b border-line pb-4">
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="h-4 w-24" />
        </div>
      ))}
    </div>
  );
}

function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <EmptyState title="Не получилось загрузить" action={<Button onClick={retry}>Повторить</Button>}>
      {errorText(error)}
    </EmptyState>
  );
}

// ───────────────────────── Компания ─────────────────────────

interface Organization {
  name: string;
  legalName: string | null;
  legalForm: "TOO" | "IP" | "OTHER";
  bin: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  isVatPayer: boolean;
  vatRateBp: number;
  defaultLocale: "ru" | "kk" | "en";
  costingMethod: "AVERAGE" | "FIFO";
}

interface CompanyForm {
  name: string;
  legalName: string;
  legalForm: Organization["legalForm"];
  bin: string;
  address: string;
  phone: string;
  email: string;
  vatRate: string;
  defaultLocale: Organization["defaultLocale"];
  costingMethod: Organization["costingMethod"];
}

function CompanyTab() {
  const toast = useToast();
  const session = useSession();
  const qc = useQueryClient();
  const canEdit = session.can("settings.organization.manage");
  const query = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });
  const { register, handleSubmit, reset, setError, formState } = useForm<CompanyForm>();
  const [vatPayer, setVatPayer] = useState(false);
  const org = query.data;

  useEffect(() => {
    if (!org) return;
    reset({
      name: org.name,
      legalName: org.legalName ?? "",
      legalForm: org.legalForm,
      bin: org.bin ?? "",
      address: org.address ?? "",
      phone: org.phone ?? "",
      email: org.email ?? "",
      vatRate: String(org.vatRateBp / 100).replace(".", ","),
      defaultLocale: org.defaultLocale,
      costingMethod: org.costingMethod,
    });
    setVatPayer(org.isVatPayer);
  }, [org, reset]);

  const save = handleSubmit(async (v) => {
    const vat = Number(v.vatRate.replace(",", "."));
    if (!Number.isFinite(vat)) return setError("vatRate", { message: "Введите число, например 16" });
    const orNull = (s: string) => s.trim() || null;
    try {
      const updated = await api<Organization>("/organization", {
        method: "PATCH",
        body: { name: v.name, legalName: orNull(v.legalName), legalForm: v.legalForm, bin: orNull(v.bin), address: orNull(v.address), phone: orNull(v.phone), email: orNull(v.email), isVatPayer: vatPayer, vatRateBp: Math.round(vat * 100), defaultLocale: v.defaultLocale, costingMethod: v.costingMethod },
      });
      qc.setQueryData(["organization"], updated);
      await session.reload();
      toast({ title: "Настройки сохранены" });
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        for (const [k, message] of Object.entries(e.fields)) setError((k === "vatRateBp" ? "vatRate" : k) as keyof CompanyForm, { message });
      } else toast({ tone: "bad", title: "Не получилось сохранить", description: errorText(e) });
    }
  });

  if (query.isPending) return <Rows />;
  if (query.isError) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  const err = formState.errors;

  return (
    <form onSubmit={save} noValidate className="max-w-[720px]">
      <fieldset disabled={!canEdit} className="flex flex-col gap-10">
        <section>
          <h2 className="text-md font-semibold text-ink">Реквизиты</h2>
          <p className="mt-1 text-base text-ink-2">Попадают в чеки, счета и накладные.</p>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <Field label="Название" error={err.name?.message} className="sm:col-span-2">
              <Input invalid={!!err.name} {...register("name")} />
            </Field>
            <Field label="Форма">
              <Select {...register("legalForm")}>
                <option value="IP">ИП</option>
                <option value="TOO">ТОО</option>
                <option value="OTHER">Другая</option>
              </Select>
            </Field>
            <Field label="БИН / ИИН" optional error={err.bin?.message}>
              <Input inputMode="numeric" maxLength={12} className="code" invalid={!!err.bin} {...register("bin")} />
            </Field>
            <Field label="Юридическое название" optional error={err.legalName?.message} className="sm:col-span-2">
              <Input placeholder="ТОО «Достык Трейд»" {...register("legalName")} />
            </Field>
            <Field label="Адрес" optional className="sm:col-span-2">
              <Input {...register("address")} />
            </Field>
            <Field label="Телефон" optional>
              <Input type="tel" placeholder="+7 700 000 00 00" {...register("phone")} />
            </Field>
            <Field label="Почта для документов" optional error={err.email?.message}>
              <Input type="email" invalid={!!err.email} {...register("email")} />
            </Field>
          </div>
        </section>

        <section className="border-t border-line-strong pt-8">
          <h2 className="text-md font-semibold text-ink">Налоги и учёт</h2>
          <div className="mt-5 flex flex-col gap-5">
            <Switch checked={vatPayer} onChange={setVatPayer} disabled={!canEdit} label="Плательщик НДС" hint="НДС выделяется в чеках и документах" />
            <div className="grid gap-5 sm:grid-cols-3">
              <Field label="Ставка НДС, %" error={err.vatRate?.message}>
                <Input numeric inputMode="decimal" disabled={!vatPayer} invalid={!!err.vatRate} {...register("vatRate")} />
              </Field>
              <Field label="Себестоимость">
                <Select {...register("costingMethod")}>
                  <option value="AVERAGE">По средней</option>
                  <option value="FIFO">FIFO</option>
                </Select>
              </Field>
              <Field label="Язык документов">
                <Select {...register("defaultLocale")}>
                  <option value="ru">Русский</option>
                  <option value="kk">Қазақша</option>
                  <option value="en">English</option>
                </Select>
              </Field>
            </div>
          </div>
        </section>

        {canEdit ? (
          <div>
            <Button type="submit" variant="primary" disabled={formState.isSubmitting}>
              {formState.isSubmitting ? "Сохраняем…" : "Сохранить"}
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <Lock size={14} /> Менять настройки компании может владелец или сотрудник с этим правом.
          </p>
        )}
      </fieldset>
    </form>
  );
}

// ───────────────────────── Сотрудники ─────────────────────────

interface Role {
  id: string;
  name: string;
  isSystem: boolean;
  isOwnerRole: boolean;
  permissions: string[];
  members: number;
}

interface Member {
  id: string;
  status: "INVITED" | "ACTIVE" | "SUSPENDED";
  isOwner: boolean;
  position: string | null;
  user: { email: string; fullName: string; lastLoginAt: string | null };
  role: { id: string; name: string };
}

const STATUS: Record<Member["status"], { tone: "ok" | "info" | "neutral"; label: string }> = {
  ACTIVE: { tone: "ok", label: "Работает" },
  INVITED: { tone: "info", label: "Приглашён" },
  SUSPENDED: { tone: "neutral", label: "Доступ закрыт" },
};

function StaffTab() {
  const toast = useToast();
  const session = useSession();
  const qc = useQueryClient();
  const canManage = session.can("staff.manage");
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api<Member[]>("/staff") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<Role[]>("/roles") });
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const assignable = (roles.data ?? []).filter((r) => !r.isOwnerRole);

  const form = useForm<InviteStaffInput>({ resolver: zodResolver(inviteStaffSchema) as never, defaultValues: { email: "", fullName: "", roleId: "", allBranches: true, branchIds: [] } });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["staff"] }), qc.invalidateQueries({ queryKey: ["roles"] }), qc.invalidateQueries({ queryKey: ["subscription"] })]);

  const invite = form.handleSubmit(async (values) => {
    try {
      const res = await api<{ inviteSent: boolean }>("/staff/invite", { body: values });
      await refresh();
      setInviting(false);
      form.reset();
      toast(res.inviteSent ? { title: "Приглашение отправлено", description: `Письмо ушло на ${values.email}.` } : { tone: "warn", title: "Сотрудник добавлен, но письмо не ушло", description: "Попросите его войти по своей почте — приглашение сработает." });
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_member") form.setError("email", { message: e.message });
      else toast({ tone: e instanceof ApiError && e.code === "plan_limit" ? "warn" : "bad", title: e instanceof ApiError && e.code === "plan_limit" ? "Лимит тарифа" : "Не получилось пригласить", description: errorText(e) });
    }
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api(`/staff/${id}`, { method: "PATCH", body }),
    onSuccess: () => refresh(),
    onError: (e) => toast({ tone: "bad", title: "Не получилось изменить", description: errorText(e) }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/staff/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await refresh();
      setRemoving(null);
      toast({ title: "Доступ сотрудника закрыт" });
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось удалить", description: errorText(e) }),
  });

  if (staff.isPending || roles.isPending) return <Rows />;
  if (staff.isError) return <LoadError error={staff.error} retry={() => void staff.refetch()} />;
  const e = form.formState.errors;

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-base text-ink-2">Каждый входит по своей почте и видит только то, что разрешает роль.</p>
        {canManage && (
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setInviting(true)}>
            Пригласить
          </Button>
        )}
      </div>

      <div className="overflow-x-auto">
        <Table>
          <thead>
            <tr>
              <Th>Сотрудник</Th>
              <Th>Роль</Th>
              <Th>Статус</Th>
              <Th>Последний вход</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {staff.data.map((m) => {
              const locked = m.isOwner || m.id === session.me?.membership?.id || !canManage;
              return (
                <Tr key={m.id}>
                  <Td className="min-w-48">
                    <span className="block text-ink">{m.user.fullName || "Без имени"}</span>
                    <span className="block text-xs text-ink-3">{m.user.email}</span>
                  </Td>
                  <Td className="min-w-44">
                    {locked ? (
                      <span className="text-ink-2">{m.role.name}</span>
                    ) : (
                      <Select aria-label="Роль" value={m.role.id} onChange={(ev) => update.mutate({ id: m.id, body: { roleId: ev.target.value } })} className="w-44">
                        {assignable.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={STATUS[m.status].tone} dot>
                      {STATUS[m.status].label}
                    </Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-ink-2">{m.user.lastLoginAt ? new Date(m.user.lastLoginAt).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "ещё не входил"}</Td>
                  <Td align="right">
                    {!locked && (
                      <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setRemoving(m)}>
                        Удалить
                      </Button>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </div>

      <Modal
        open={inviting}
        onClose={() => setInviting(false)}
        title="Пригласить сотрудника"
        description="Он получит письмо и войдёт по своей почте — пароль не нужен."
        footer={
          <>
            <Button onClick={() => setInviting(false)}>Отмена</Button>
            <Button variant="primary" disabled={form.formState.isSubmitting} onClick={() => void invite()}>
              {form.formState.isSubmitting ? "Отправляем…" : "Отправить приглашение"}
            </Button>
          </>
        }
      >
        <form onSubmit={invite} noValidate className="flex flex-col gap-5">
          <Field label="Имя" error={e.fullName?.message}>
            <Input autoFocus placeholder="Айгерим Сейтказы" invalid={!!e.fullName} {...form.register("fullName")} />
          </Field>
          <Field label="Почта" error={e.email?.message}>
            <Input type="email" placeholder="aigerim@company.kz" invalid={!!e.email} {...form.register("email")} />
          </Field>
          <Field label="Роль" error={e.roleId ? "Выберите роль" : undefined} hint="Права роли можно настроить на вкладке «Роли и права»">
            <Select invalid={!!e.roleId} {...form.register("roleId")}>
              <option value="">Выберите роль</option>
              {assignable.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        size="sm"
        title="Закрыть доступ?"
        description={removing?.user.fullName || removing?.user.email}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>Оставить</Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => removing && remove.mutate(removing.id)}>
              Закрыть доступ
            </Button>
          </>
        }
      >
        <p className="text-base text-ink-2">Сотрудник сразу потеряет доступ к компании. Его чеки, заказы и записи в журнале сохранятся.</p>
      </Modal>
    </>
  );
}

// ───────────────────────── Роли и права ─────────────────────────

function RolesTab() {
  const toast = useToast();
  const session = useSession();
  const qc = useQueryClient();
  const canManage = session.can("staff.role.manage");
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<Role[]>("/roles") });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");

  const selected = roles.data?.find((r) => r.id === selectedId) ?? roles.data?.find((r) => !r.isOwnerRole) ?? roles.data?.[0];
  useEffect(() => {
    if (selected) setDraft(new Set(selected.permissions));
  }, [selected?.id, selected?.permissions]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = useMemo(() => !!selected && (draft.size !== selected.permissions.length || selected.permissions.some((p) => !draft.has(p))), [draft, selected]);
  const readOnly = !canManage || !!selected?.isOwnerRole;

  const save = useMutation({
    mutationFn: () => api(`/roles/${selected!.id}`, { method: "PATCH", body: { name: selected!.name, permissions: [...draft] } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["roles"] });
      toast({ title: "Права роли сохранены", description: "Изменения уже действуют для сотрудников с этой ролью." });
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось сохранить", description: errorText(e) }),
  });

  const create = useMutation({
    mutationFn: () => api<Role>("/roles", { body: { name: newName, permissions: [] } }),
    onSuccess: async (role) => {
      await qc.invalidateQueries({ queryKey: ["roles"] });
      setSelectedId(role.id);
      setCreating(false);
      setNewName("");
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось создать роль", description: e instanceof ApiError ? (e.fields.name ?? e.message) : undefined }),
  });

  const remove = useMutation({
    mutationFn: () => api(`/roles/${selected!.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSelectedId(null);
      await qc.invalidateQueries({ queryKey: ["roles"] });
      toast({ title: "Роль удалена" });
    },
    onError: (e) => toast({ tone: "warn", title: "Роль не удалена", description: errorText(e) }),
  });

  if (roles.isPending) return <Rows />;
  if (roles.isError) return <LoadError error={roles.error} retry={() => void roles.refetch()} />;
  if (!selected) return null;

  const toggle = (code: string, on: boolean) =>
    setDraft((d) => {
      const next = new Set(d);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });

  return (
    <div className="grid gap-8 lg:grid-cols-[240px_1fr]">
      <div>
        <ul className="flex flex-col gap-0.5">
          {roles.data.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => setSelectedId(r.id)}
                className={cn("flex h-10 w-full items-center justify-between gap-3 rounded-md px-3 text-left text-base transition-colors duration-150", r.id === selected.id ? "bg-sunken font-medium text-ink" : "text-ink-2 hover:bg-sunken/60 hover:text-ink")}
              >
                <span className="truncate">{r.name}</span>
                <span className="num text-sm font-normal text-ink-3">{r.members}</span>
              </button>
            </li>
          ))}
        </ul>
        {canManage && (
          <Button variant="ghost" icon={<Plus size={16} />} onClick={() => setCreating(true)} className="mt-2">
            Новая роль
          </Button>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong pb-4">
          <div>
            <h2 className="text-md font-semibold text-ink">{selected.name}</h2>
            <p className="text-sm text-ink-2">
              {selected.isOwnerRole ? "Полный доступ. Изменить нельзя." : `${draft.size} из ${PERMISSION_GROUPS.reduce((n, g) => n + g.permissions.length, 0)} прав · сотрудников: ${selected.members}`}
            </p>
          </div>
          {!readOnly && (
            <div className="flex gap-2">
              {!selected.isSystem && (
                <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
                  Удалить роль
                </Button>
              )}
              <Button variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? "Сохраняем…" : "Сохранить"}
              </Button>
            </div>
          )}
        </div>

        <div className="grid gap-x-10 md:grid-cols-2">
          {PERMISSION_GROUPS.map((g) => {
            const codes = g.permissions.map((p) => p.code as PermissionCode);
            const all = codes.every((c) => draft.has(c));
            return (
              <fieldset key={g.key} disabled={readOnly} className="border-b border-line py-5">
                <legend className="float-left mb-2 flex w-full items-center justify-between">
                  <span className="text-base font-semibold text-ink">{g.title}</span>
                  {!readOnly && (
                    <button type="button" onClick={() => codes.forEach((c) => toggle(c, !all))} className="text-sm text-ink-3 transition-colors duration-150 hover:text-ink">
                      {all ? "Снять все" : "Выбрать все"}
                    </button>
                  )}
                </legend>
                <div className="clear-both relative">
                  {g.permissions.map((p) => (
                    <Checkbox key={p.code} label={p.title} checked={selected.isOwnerRole || draft.has(p.code)} onChange={(ev) => toggle(p.code, ev.target.checked)} disabled={readOnly} className="relative" />
                  ))}
                </div>
              </fieldset>
            );
          })}
        </div>
      </div>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        size="sm"
        title="Новая роль"
        footer={
          <>
            <Button onClick={() => setCreating(false)}>Отмена</Button>
            <Button variant="primary" disabled={newName.trim().length < 2 || create.isPending} onClick={() => create.mutate()}>
              Создать
            </Button>
          </>
        }
      >
        <Field label="Название" hint="Например: Старший кассир. Права отметите на следующем шаге.">
          <Input autoFocus value={newName} onChange={(ev) => setNewName(ev.target.value)} onKeyDown={(ev) => ev.key === "Enter" && newName.trim().length >= 2 && create.mutate()} />
        </Field>
      </Modal>
    </div>
  );
}

// ───────────────────────── Безопасность ─────────────────────────

function SecurityTab() {
  const toast = useToast();
  const session = useSession();
  const enabled = !!session.me?.user.twoFactorEnabled;
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async () => {
    setBusy(true);
    try {
      const res = await api<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", { method: "POST" });
      setSetup({ secret: res.secret, qr: await QRCode.toString(res.otpauthUrl, { type: "svg", margin: 0, color: { dark: "#1a1a18", light: "#ffffff" } }) });
    } catch (e) {
      toast({ tone: "bad", title: "Не получилось начать настройку", description: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  const submit = async (path: "enable" | "disable") => {
    setBusy(true);
    setError("");
    try {
      await api(`/auth/2fa/${path}`, { body: { code } });
      await session.reload();
      setSetup(null);
      setCode("");
      toast({ title: path === "enable" ? "Двухфакторная защита включена" : "Двухфакторная защита отключена" });
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.code ?? e.message) : "Попробуйте ещё раз");
    } finally {
      setBusy(false);
    }
  };

  const codeField = (
    <Field label="Код из приложения" error={error || undefined} className="max-w-[220px]">
      <Input inputMode="numeric" maxLength={6} placeholder="000000" className="code text-center tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} invalid={!!error} />
    </Field>
  );

  return (
    <div className="max-w-[640px]">
      <div className="flex items-start gap-4">
        <ShieldCheck size={24} className={enabled ? "text-ok" : "text-ink-3"} />
        <div>
          <h2 className="text-md font-semibold text-ink">Двухфакторная защита {enabled ? "включена" : "выключена"}</h2>
          <p className="mt-1 text-base text-ink-2">
            После кода из письма Kassa попросит код из приложения-аутентификатора (Google Authenticator, Яндекс Ключ, 1Password). Рекомендуем владельцу: даже с доступом к вашей почте в аккаунт не войти.
          </p>
        </div>
      </div>

      <div className="mt-6 border-t border-line pt-6">
        {enabled ? (
          <div className="flex flex-wrap items-end gap-3">
            {codeField}
            <Button variant="danger" disabled={code.length !== 6 || busy} onClick={() => void submit("disable")}>
              Отключить
            </Button>
          </div>
        ) : !setup ? (
          <Button variant="primary" disabled={busy} onClick={() => void start()}>
            Включить
          </Button>
        ) : (
          <div className="flex flex-col gap-6 sm:flex-row">
            <div className="size-44 shrink-0 rounded-md border border-line bg-[#fff] p-3" dangerouslySetInnerHTML={{ __html: setup.qr }} />
            <div className="flex flex-col gap-4">
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-base text-ink-2">
                <li>Отсканируйте код приложением-аутентификатором.</li>
                <li>Введите шесть цифр, которые оно покажет.</li>
              </ol>
              <p className="text-sm text-ink-3">
                Не сканируется? Введите ключ вручную: <span className="code break-all text-ink">{setup.secret}</span>
              </p>
              <div className="flex flex-wrap items-end gap-3">
                {codeField}
                <Button variant="primary" disabled={code.length !== 6 || busy} onClick={() => void submit("enable")}>
                  Подтвердить
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────── Тариф ─────────────────────────

interface Subscription {
  plan: string;
  planName: string;
  status: string;
  trialDaysLeft: number | null;
  limits: Record<"employees" | "registers" | "branches", number | null>;
  usage: Record<"employees" | "registers" | "branches", number>;
}

function PlanTab() {
  const query = useQuery({ queryKey: ["subscription"], queryFn: () => api<Subscription>("/subscription") });
  if (query.isPending) return <Rows n={3} />;
  if (query.isError) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  const s = query.data;
  const price = PLANS.find((p) => p.code === s.plan)?.priceMonthly ?? 0;
  const rows = [
    ["Сотрудники", "employees"],
    ["Кассы", "registers"],
    ["Филиалы", "branches"],
  ] as const;

  return (
    <div className="max-w-[640px]">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-strong pb-6">
        <div>
          <p className="text-sm text-ink-2">{s.status === "TRIAL" ? "Пробный период" : s.status === "TRIAL_ENDED" ? "Пробный период закончился" : "Ваш тариф"}</p>
          <p className="mt-1 text-xl font-semibold tracking-tight text-ink">{s.status === "TRIAL" ? `Осталось ${s.trialDaysLeft} дн.` : s.planName}</p>
          <p className="mt-1 text-base text-ink-2">
            {s.status === "TRIAL" ? "Открыты все функции. Потом аккаунт перейдёт на бесплатный тариф — данные сохранятся." : price ? `${formatMoney(price)} в месяц` : "Бесплатно, без срока"}
          </p>
        </div>
        <Badge tone={s.status === "TRIAL" ? "accent" : "neutral"}>{s.planName}</Badge>
      </div>
      <dl>
        {rows.map(([label, key]) => {
          const max = s.limits[key];
          const used = s.usage[key];
          const over = max !== null && used >= max;
          return (
            <div key={key} className="border-b border-line py-4">
              <div className="flex items-baseline justify-between">
                <dt className="text-base text-ink">{label}</dt>
                <dd className={cn("num text-base", over ? "text-warn" : "text-ink")}>
                  {used} {max === null ? "· без ограничений" : `из ${max}`}
                </dd>
              </div>
              {max !== null && (
                <div className="mt-2 h-1 rounded-full bg-sunken">
                  <div className={cn("h-1 rounded-full", over ? "bg-warn" : "bg-accent-ink")} style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
                </div>
              )}
            </div>
          );
        })}
      </dl>
      <p className="mt-6 text-sm text-ink-3">Оплата тарифов появится на этапе 9. Сейчас лимиты уже проверяются на сервере.</p>
    </div>
  );
}

// ───────────────────────── Страница ─────────────────────────

function Settings() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const tab = (params.get("tab") as Tab) || "company";
  const canSeeStaff = session.can("staff.view");

  const items = [
    { value: "company" as const, label: "Компания" },
    ...(canSeeStaff ? [{ value: "staff" as const, label: "Сотрудники" }, { value: "roles" as const, label: "Роли и права" }] : []),
    { value: "security" as const, label: "Безопасность" },
    { value: "plan" as const, label: "Тариф" },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Настройки" sub={session.me?.organization?.name} />
      <Tabs value={tab} onChange={(t) => router.replace(`/settings?tab=${t}`, { scroll: false })} items={items} />
      {tab === "company" && <CompanyTab />}
      {tab === "staff" && canSeeStaff && <StaffTab />}
      {tab === "roles" && canSeeStaff && <RolesTab />}
      {tab === "security" && <SecurityTab />}
      {tab === "plan" && <PlanTab />}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <Settings />
    </Suspense>
  );
}
