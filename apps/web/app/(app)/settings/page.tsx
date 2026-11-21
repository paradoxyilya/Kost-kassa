"use client";
import { LocationSettings } from "@/components/location-settings";
import { IntegrationsSettings } from "@/components/integrations-settings";
import { useIntMsg } from "@/lib/messages/integrations";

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
import { usePlanName } from "@/lib/i18n";
import { useSetMsg } from "@/lib/messages/settings";
import { usePermMsg, useRoleName } from "@/lib/messages/permissions";

type Tab = "locations" | "company" | "staff" | "roles" | "security" | "plan" | "integrations";

// перевод и ошибка на языке интерфейса
function useST() {
  const { t, dateLocale } = useSetMsg();
  return { t, dateLocale, errorText: (e: unknown) => (e instanceof ApiError ? e.message : t("error")) };
}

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
  const { t, errorText } = useST();
  return (
    <EmptyState title={t("loadFailed")} action={<Button onClick={retry}>{t("retry")}</Button>}>
      {errorText(error)}
    </EmptyState>
  );
}

// ---------- компания ----------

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
  const { t, errorText } = useST();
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
    if (!Number.isFinite(vat)) return setError("vatRate", { message: t("vatNumber") });
    const orNull = (s: string) => s.trim() || null;
    try {
      const updated = await api<Organization>("/organization", {
        method: "PATCH",
        body: { name: v.name, legalName: orNull(v.legalName), legalForm: v.legalForm, bin: orNull(v.bin), address: orNull(v.address), phone: orNull(v.phone), email: orNull(v.email), isVatPayer: vatPayer, vatRateBp: Math.round(vat * 100), defaultLocale: v.defaultLocale, costingMethod: v.costingMethod },
      });
      qc.setQueryData(["organization"], updated);
      await session.reload();
      toast({ title: t("saved") });
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) {
        for (const [k, message] of Object.entries(e.fields)) setError((k === "vatRateBp" ? "vatRate" : k) as keyof CompanyForm, { message });
      } else toast({ tone: "bad", title: t("saveFailed"), description: errorText(e) });
    }
  });

  if (query.isPending) return <Rows />;
  if (query.isError) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  const err = formState.errors;

  return (
    <form onSubmit={save} noValidate className="max-w-[720px]">
      <fieldset disabled={!canEdit} className="flex flex-col gap-10">
        <section>
          <h2 className="text-md font-semibold text-ink">{t("details")}</h2>
          <p className="mt-1 text-base text-ink-2">{t("detailsText")}</p>
          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <Field label={t("name")} error={err.name?.message} className="sm:col-span-2">
              <Input invalid={!!err.name} {...register("name")} />
            </Field>
            <Field label={t("form")}>
              <Select {...register("legalForm")}>
                <option value="IP">{t("ip")}</option>
                <option value="TOO">{t("too")}</option>
                <option value="OTHER">{t("other")}</option>
              </Select>
            </Field>
            <Field label={t("binIin")} optional error={err.bin?.message}>
              <Input inputMode="numeric" maxLength={12} className="code" invalid={!!err.bin} {...register("bin")} />
            </Field>
            <Field label={t("legalName")} optional error={err.legalName?.message} className="sm:col-span-2">
              <Input placeholder={t("legalNamePh")} {...register("legalName")} />
            </Field>
            <Field label={t("address")} optional className="sm:col-span-2">
              <Input {...register("address")} />
            </Field>
            <Field label={t("phone")} optional>
              <Input type="tel" placeholder="+7 700 000 00 00" {...register("phone")} />
            </Field>
            <Field label={t("docEmail")} optional error={err.email?.message}>
              <Input type="email" invalid={!!err.email} {...register("email")} />
            </Field>
          </div>
        </section>

        <section className="border-t border-line-strong pt-8">
          <h2 className="text-md font-semibold text-ink">{t("taxes")}</h2>
          <div className="mt-5 flex flex-col gap-5">
            <Switch checked={vatPayer} onChange={setVatPayer} disabled={!canEdit} label={t("vatPayer")} hint={t("vatPayerHint")} />
            <div className="grid gap-5 sm:grid-cols-3">
              <Field label={t("vatRate")} error={err.vatRate?.message}>
                <Input numeric inputMode="decimal" disabled={!vatPayer} invalid={!!err.vatRate} {...register("vatRate")} />
              </Field>
              <Field label={t("costing")}>
                <Select {...register("costingMethod")}>
                  <option value="AVERAGE">{t("average")}</option>
                  <option value="FIFO">FIFO</option>
                </Select>
              </Field>
              <Field label={t("docLang")}>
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
              {formState.isSubmitting ? t("saving") : t("save")}
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-ink-3">
            <Lock size={14} /> {t("onlyOwner")}
          </p>
        )}
      </fieldset>
    </form>
  );
}

// ---------- сотрудники ----------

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

const STATUS_TONE: Record<Member["status"], "ok" | "info" | "neutral"> = { ACTIVE: "ok", INVITED: "info", SUSPENDED: "neutral" };

function StaffTab() {
  const toast = useToast();
  const session = useSession();
  const qc = useQueryClient();
  const canManage = session.can("staff.manage");
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api<Member[]>("/staff") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api<Role[]>("/roles") });
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Member | null>(null);
  const { t, errorText, dateLocale } = useST();
  const roleName = useRoleName();
  const assignable = (roles.data ?? []).filter((r) => !r.isOwnerRole);

  const form = useForm<InviteStaffInput>({ resolver: zodResolver(inviteStaffSchema) as never, defaultValues: { email: "", fullName: "", roleId: "", allBranches: true, branchIds: [] } });
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ["staff"] }), qc.invalidateQueries({ queryKey: ["roles"] }), qc.invalidateQueries({ queryKey: ["subscription"] })]);

  const invite = form.handleSubmit(async (values) => {
    try {
      const res = await api<{ inviteSent: boolean }>("/staff/invite", { body: values });
      await refresh();
      setInviting(false);
      form.reset();
      toast(res.inviteSent ? { title: t("inviteSent"), description: t("inviteSentText", { e: values.email }) } : { tone: "warn", title: t("inviteNoMail"), description: t("inviteNoMailText") });
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_member") form.setError("email", { message: e.message });
      else toast({ tone: e instanceof ApiError && e.code === "plan_limit" ? "warn" : "bad", title: e instanceof ApiError && e.code === "plan_limit" ? t("planLimit") : t("inviteFailed"), description: errorText(e) });
    }
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: object }) => api(`/staff/${id}`, { method: "PATCH", body }),
    onSuccess: () => refresh(),
    onError: (e) => toast({ tone: "bad", title: t("changeFailed"), description: errorText(e) }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/staff/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await refresh();
      setRemoving(null);
      toast({ title: t("accessClosed") });
    },
    onError: (e) => toast({ tone: "bad", title: t("deleteFailed"), description: errorText(e) }),
  });

  if (staff.isPending || roles.isPending) return <Rows />;
  if (staff.isError) return <LoadError error={staff.error} retry={() => void staff.refetch()} />;
  const e = form.formState.errors;

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-base text-ink-2">{t("staffIntro")}</p>
        {canManage && (
          <Button variant="primary" icon={<UserPlus size={16} />} onClick={() => setInviting(true)}>
            {t("invite")}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto">
        <Table>
          <thead>
            <tr>
              <Th>{t("employee")}</Th>
              <Th>{t("role")}</Th>
              <Th>{t("status")}</Th>
              <Th>{t("lastLogin")}</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {staff.data.map((m) => {
              const locked = m.isOwner || m.id === session.me?.membership?.id || !canManage;
              return (
                <Tr key={m.id}>
                  <Td className="min-w-48">
                    <span className="block text-ink">{m.user.fullName || t("noName")}</span>
                    <span className="block text-xs text-ink-3">{m.user.email}</span>
                  </Td>
                  <Td className="min-w-44">
                    {locked ? (
                      <span className="text-ink-2">{roleName(m.role.name)}</span>
                    ) : (
                      <Select aria-label={t("role")} value={m.role.id} onChange={(ev) => update.mutate({ id: m.id, body: { roleId: ev.target.value } })} className="w-44">
                        {assignable.map((r) => (
                          <option key={r.id} value={r.id}>
                            {roleName(r.name)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Td>
                  <Td>
                    <Badge tone={STATUS_TONE[m.status]} dot>
                      {t(`st.${m.status}`)}
                    </Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-ink-2">{m.user.lastLoginAt ? new Date(m.user.lastLoginAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : t("neverLogged")}</Td>
                  <Td align="right">
                    {!locked && (
                      <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setRemoving(m)}>
                        {t("del")}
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
        title={t("inviteTitle")}
        description={t("inviteDesc")}
        footer={
          <>
            <Button onClick={() => setInviting(false)}>{t("cancel")}</Button>
            <Button variant="primary" disabled={form.formState.isSubmitting} onClick={() => void invite()}>
              {form.formState.isSubmitting ? t("sending") : t("sendInvite")}
            </Button>
          </>
        }
      >
        <form onSubmit={invite} noValidate className="flex flex-col gap-5">
          <Field label={t("personName")} error={e.fullName?.message}>
            <Input autoFocus placeholder={t("personPh")} invalid={!!e.fullName} {...form.register("fullName")} />
          </Field>
          <Field label={t("email")} error={e.email?.message}>
            <Input type="email" placeholder="aigerim@company.kz" invalid={!!e.email} {...form.register("email")} />
          </Field>
          <Field label={t("role")} error={e.roleId ? t("pickRole") : undefined} hint={t("roleHint")}>
            <Select invalid={!!e.roleId} {...form.register("roleId")}>
              <option value="">{t("pickRole")}</option>
              {assignable.map((r) => (
                <option key={r.id} value={r.id}>
                  {roleName(r.name)}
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
        title={t("closeAccessQ")}
        description={removing?.user.fullName || removing?.user.email}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>{t("keep")}</Button>
            <Button variant="danger" disabled={remove.isPending} onClick={() => removing && remove.mutate(removing.id)}>
              {t("closeAccess")}
            </Button>
          </>
        }
      >
        <p className="text-base text-ink-2">{t("closeAccessText")}</p>
      </Modal>
    </>
  );
}

// ---------- роли и права ----------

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
  const { t, errorText } = useST();
  const { t: tp } = usePermMsg();
  const roleName = useRoleName();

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
      toast({ title: t("roleSaved"), description: t("roleSavedText") });
    },
    onError: (e) => toast({ tone: "bad", title: t("saveFailed"), description: errorText(e) }),
  });

  const create = useMutation({
    mutationFn: () => api<Role>("/roles", { body: { name: newName, permissions: [] } }),
    onSuccess: async (role) => {
      await qc.invalidateQueries({ queryKey: ["roles"] });
      setSelectedId(role.id);
      setCreating(false);
      setNewName("");
    },
    onError: (e) => toast({ tone: "bad", title: t("roleCreateFailed"), description: e instanceof ApiError ? (e.fields.name ?? e.message) : undefined }),
  });

  const remove = useMutation({
    mutationFn: () => api(`/roles/${selected!.id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSelectedId(null);
      await qc.invalidateQueries({ queryKey: ["roles"] });
      toast({ title: t("roleDeleted") });
    },
    onError: (e) => toast({ tone: "warn", title: t("roleNotDeleted"), description: errorText(e) }),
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
                <span className="truncate">{roleName(r.name)}</span>
                <span className="num text-sm font-normal text-ink-3">{r.members}</span>
              </button>
            </li>
          ))}
        </ul>
        {canManage && (
          <Button variant="ghost" icon={<Plus size={16} />} onClick={() => setCreating(true)} className="mt-2">
            {t("newRole")}
          </Button>
        )}
      </div>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong pb-4">
          <div>
            <h2 className="text-md font-semibold text-ink">{roleName(selected.name)}</h2>
            <p className="text-sm text-ink-2">
              {selected.isOwnerRole ? t("fullAccess") : t("rightsOf", { n: draft.size, all: PERMISSION_GROUPS.reduce((n, g) => n + g.permissions.length, 0), m: selected.members })}
            </p>
          </div>
          {!readOnly && (
            <div className="flex gap-2">
              {!selected.isSystem && (
                <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
                  {t("deleteRole")}
                </Button>
              )}
              <Button variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? t("saving") : t("save")}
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
                  <span className="text-base font-semibold text-ink">{tp(`g.${g.key}` as Parameters<typeof tp>[0])}</span>
                  {!readOnly && (
                    <button type="button" onClick={() => codes.forEach((c) => toggle(c, !all))} className="text-sm text-ink-3 transition-colors duration-150 hover:text-ink">
                      {all ? t("unselectAll") : t("selectAll")}
                    </button>
                  )}
                </legend>
                <div className="clear-both relative">
                  {g.permissions.map((p) => (
                    <Checkbox key={p.code} label={tp(p.code as Parameters<typeof tp>[0])} checked={selected.isOwnerRole || draft.has(p.code)} onChange={(ev) => toggle(p.code, ev.target.checked)} disabled={readOnly} className="relative" />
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
        title={t("newRole")}
        footer={
          <>
            <Button onClick={() => setCreating(false)}>{t("cancel")}</Button>
            <Button variant="primary" disabled={newName.trim().length < 2 || create.isPending} onClick={() => create.mutate()}>
              {t("create")}
            </Button>
          </>
        }
      >
        <Field label={t("name")} hint={t("roleNameHint")}>
          <Input autoFocus value={newName} onChange={(ev) => setNewName(ev.target.value)} onKeyDown={(ev) => ev.key === "Enter" && newName.trim().length >= 2 && create.mutate()} />
        </Field>
      </Modal>
    </div>
  );
}

// ---------- безопасность ----------

function SecurityTab() {
  const toast = useToast();
  const session = useSession();
  const enabled = !!session.me?.user.twoFactorEnabled;
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { t, errorText } = useST();

  const start = async () => {
    setBusy(true);
    try {
      const res = await api<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", { method: "POST" });
      setSetup({ secret: res.secret, qr: await QRCode.toString(res.otpauthUrl, { type: "svg", margin: 0, color: { dark: "#1a1a18", light: "#ffffff" } }) });
    } catch (e) {
      toast({ tone: "bad", title: t("setupFailed"), description: errorText(e) });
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
      toast({ title: path === "enable" ? t("twoFaOn") : t("twoFaOff") });
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.code ?? e.message) : t("tryAgain"));
    } finally {
      setBusy(false);
    }
  };

  const codeField = (
    <Field label={t("appCode")} error={error || undefined} className="max-w-[220px]">
      <Input inputMode="numeric" maxLength={6} placeholder="000000" className="code text-center tracking-[0.3em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} invalid={!!error} />
    </Field>
  );

  return (
    <div className="max-w-[640px]">
      <div className="flex items-start gap-4">
        <ShieldCheck size={24} className={enabled ? "text-ok" : "text-ink-3"} />
        <div>
          <h2 className="text-md font-semibold text-ink">{enabled ? t("twoFaTitleOn") : t("twoFaTitleOff")}</h2>
          <p className="mt-1 text-base text-ink-2">
            {t("twoFaText")}
          </p>
        </div>
      </div>

      <div className="mt-6 border-t border-line pt-6">
        {enabled ? (
          <div className="flex flex-wrap items-end gap-3">
            {codeField}
            <Button variant="danger" disabled={code.length !== 6 || busy} onClick={() => void submit("disable")}>
              {t("disable")}
            </Button>
          </div>
        ) : !setup ? (
          <Button variant="primary" disabled={busy} onClick={() => void start()}>
            {t("enable")}
          </Button>
        ) : (
          <div className="flex flex-col gap-6 sm:flex-row">
            <div className="size-44 shrink-0 rounded-md border border-line bg-[#fff] p-3" dangerouslySetInnerHTML={{ __html: setup.qr }} />
            <div className="flex flex-col gap-4">
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-base text-ink-2">
                <li>{t("scanStep")}</li>
                <li>{t("digitsStep")}</li>
              </ol>
              <p className="text-sm text-ink-3">
                {t("manualKey")} <span className="code break-all text-ink">{setup.secret}</span>
              </p>
              <div className="flex flex-wrap items-end gap-3">
                {codeField}
                <Button variant="primary" disabled={code.length !== 6 || busy} onClick={() => void submit("enable")}>
                  {t("confirm")}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- тариф ----------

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
  const { t } = useST();
  const planName = usePlanName();
  if (query.isPending) return <Rows n={3} />;
  if (query.isError) return <LoadError error={query.error} retry={() => void query.refetch()} />;
  const s = { ...query.data, planName: planName(query.data.plan, query.data.planName) };
  const price = PLANS.find((p) => p.code === s.plan)?.priceMonthly ?? 0;
  const rows = [
    [t("employees"), "employees"],
    [t("registers"), "registers"],
    [t("branches"), "branches"],
  ] as const;

  return (
    <div className="max-w-[640px]">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-strong pb-6">
        <div>
          <p className="text-sm text-ink-2">{s.status === "TRIAL" ? t("trial") : s.status === "TRIAL_ENDED" ? t("trialEnded") : t("yourPlan")}</p>
          <p className="mt-1 text-xl font-semibold tracking-tight text-ink">{s.status === "TRIAL" ? t("daysLeft", { n: s.trialDaysLeft }) : s.planName}</p>
          <p className="mt-1 text-base text-ink-2">
            {s.status === "TRIAL" ? t("trialText") : price ? t("perMonth", { x: formatMoney(price) }) : t("free")}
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
                  {used} {max === null ? t("unlimited") : t("ofMax", { n: max })}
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
      <p className="mt-6 text-sm text-ink-3">{t("billingNote")}</p>
    </div>
  );
}

// ---------- сама страница ----------

function Settings() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const tab = (params.get("tab") as Tab) || "company";
  const canSeeStaff = session.can("staff.view");
  const { t } = useST();
  const intMsg = useIntMsg();
  const canIntegrate = session.can("settings.integration.manage");

  const items = [
    { value: "company" as const, label: t("tab.company") },
    ...(session.can("settings.branch.manage") ? [{ value: "locations" as const, label: t("tab.locations") }] : []),
    ...(canSeeStaff ? [{ value: "staff" as const, label: t("tab.staff") }, { value: "roles" as const, label: t("tab.roles") }] : []),
    ...(canIntegrate ? [{ value: "integrations" as const, label: intMsg.t("tab") }] : []),
    { value: "security" as const, label: t("tab.security") },
    { value: "plan" as const, label: t("tab.plan") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} sub={session.me?.organization?.name} />
      <Tabs value={tab} onChange={(next) => router.replace(`/settings?tab=${next}`, { scroll: false })} items={items} />
      {tab === "company" && <CompanyTab />}
      {tab === "locations" && session.can("settings.branch.manage") && <LocationSettings />}
      {tab === "staff" && canSeeStaff && <StaffTab />}
      {tab === "roles" && canSeeStaff && <RolesTab />}
      {tab === "security" && <SecurityTab />}
      {tab === "plan" && <PlanTab />}
      {tab === "integrations" && canIntegrate && <IntegrationsSettings />}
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
