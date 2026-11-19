"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { KeyRound, Lock, MoreHorizontal, ShieldCheck, ShieldOff, Unlock, Users } from "lucide-react";
import { Badge, Button, EmptyState, IconButton, SearchInput, Segmented, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { ConfirmModal, errorText, fmtDate, Pagination, type Paged } from "@/lib/admin";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  platformRole: "SUPERADMIN" | null;
  blockedAt: string | null;
  blockReason: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  hasPassword: boolean;
  twoFactorEnabled: boolean;
  memberships: { id: string; isOwner: boolean; status: string; role: { id: string; name: string }; organization: { id: string; name: string; status: string } }[];
}

type Action = { kind: "block" | "unblock" | "reset" | "grant" | "revoke"; user: UserRow };

const ACTION_TEXT: Record<Action["kind"], { title: string; confirm: string; danger?: boolean; reason?: boolean; text: (u: UserRow) => string }> = {
  block: { title: "Заблокировать пользователя?", confirm: "Заблокировать", danger: true, reason: true, text: (u) => `${u.email} не сможет войти, все его сессии на всех устройствах завершатся сразу.` },
  unblock: { title: "Разблокировать пользователя?", confirm: "Разблокировать", text: (u) => `${u.email} снова сможет войти.` },
  reset: { title: "Сбросить пароль?", confirm: "Отправить письмо", text: (u) => `На ${u.email} придёт код для смены пароля. Все текущие сессии пользователя завершатся. Пароль вы не увидите и не задаёте.` },
  grant: { title: "Сделать администратором платформы?", confirm: "Выдать доступ", danger: true, text: (u) => `${u.email} получит доступ ко всем компаниям, пользователям и настройкам платформы.` },
  revoke: { title: "Снять роль администратора платформы?", confirm: "Снять роль", text: (u) => `${u.email} потеряет доступ к админ-панели сразу.` },
};

function UsersTable() {
  const params = useSearchParams();
  const toast = useToast();
  const qc = useQueryClient();
  const { me } = useSession();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "blocked" | "superadmin" | "no_org">((params.get("filter") as "blocked") ?? "all");
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [search, filter]);

  const query = new URLSearchParams({ page: String(page), pageSize: "20", filter, ...(search ? { q: search } : {}) });
  const list = useQuery({ queryKey: ["admin", "users", query.toString()], queryFn: () => api<Paged<UserRow>>(`/admin/users?${query}`), placeholderData: keepPreviousData });

  const run = useMutation({
    mutationFn: ({ a, reason }: { a: Action; reason: string }) => {
      const id = a.user.id;
      if (a.kind === "block" || a.kind === "unblock") return api(`/admin/users/${id}/block`, { method: "PATCH", body: { blocked: a.kind === "block", reason: reason || undefined } });
      if (a.kind === "reset") return api(`/admin/users/${id}/reset-password`, { method: "POST" });
      return api(`/admin/users/${id}/platform-role`, { method: "PATCH", body: { platformRole: a.kind === "grant" ? "SUPERADMIN" : null } });
    },
    onSuccess: (_, { a }) => {
      void qc.invalidateQueries({ queryKey: ["admin"] });
      toast({ tone: "ok", title: { block: "Пользователь заблокирован", unblock: "Пользователь разблокирован", reset: "Письмо для смены пароля отправлено", grant: "Роль выдана", revoke: "Роль снята" }[a.kind] });
      setAction(null);
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось", description: errorText(e) }),
  });

  const t = action ? ACTION_TEXT[action.kind] : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Пользователи" sub={list.data ? `${list.data.total} найдено` : " "} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Почта, имя, телефон, компания или БИН" className="w-full sm:w-80" />
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Все" },
            { value: "blocked", label: "Заблокированные" },
            { value: "superadmin", label: "Суперадмины" },
            { value: "no_org", label: "Без компании" },
          ]}
        />
      </div>

      {list.isError ? (
        <EmptyState title="Не получилось загрузить" action={<Button onClick={() => void list.refetch()}>Повторить</Button>}>
          {errorText(list.error)}
        </EmptyState>
      ) : !list.data ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : list.data.items.length === 0 ? (
        <EmptyState icon={<Users size={24} />} title="Никого не нашли" />
      ) : (
        <div>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>Пользователь</Th>
                  <Th>Компании и роли</Th>
                  <Th>Защита</Th>
                  <Th>Последний вход</Th>
                  <Th>Статус</Th>
                  <Th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((u) => {
                  const self = u.id === me?.user.id;
                  return (
                    <Tr key={u.id}>
                      <Td className="max-w-64">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-ink">{u.fullName || "—"}</span>
                          {u.platformRole && <Badge tone="accent">Суперадмин</Badge>}
                        </span>
                        <span className="block truncate text-xs text-ink-3">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ""}
                        </span>
                      </Td>
                      <Td className="max-w-72">
                        {u.memberships.length === 0 ? (
                          <span className="text-ink-3">нет</span>
                        ) : (
                          u.memberships.map((m) => (
                            <span key={m.id} className="block truncate text-sm">
                              <Link href={`/admin/organizations/${m.organization.id}`} className="text-ink hover:underline">
                                {m.organization.name}
                              </Link>{" "}
                              <span className="text-ink-3">· {m.isOwner ? "Владелец" : m.role.name}</span>
                            </span>
                          ))
                        )}
                      </Td>
                      <Td className="text-sm text-ink-2">
                        {u.hasPassword ? "пароль" : "только код"}
                        {u.twoFactorEnabled ? " · 2FA" : ""}
                      </Td>
                      <Td className="text-ink-2">{fmtDate(u.lastLoginAt, true)}</Td>
                      <Td title={u.blockReason ?? undefined}>{u.blockedAt ? <Badge tone="bad">Заблокирован</Badge> : <Badge tone="ok">Активен</Badge>}</Td>
                      <Td className="relative">
                        {!self && (
                          <IconButton label="Действия" onClick={() => setMenu(menu === u.id ? null : u.id)}>
                            <MoreHorizontal size={18} />
                          </IconButton>
                        )}
                        {menu === u.id && (
                          <div role="menu" className="absolute right-2 z-20 mt-1 w-60 rounded-md border border-line-strong bg-surface py-1 shadow-pop" onMouseLeave={() => setMenu(null)}>
                            {[
                              u.blockedAt ? { kind: "unblock" as const, icon: Unlock, label: "Разблокировать" } : { kind: "block" as const, icon: Lock, label: "Заблокировать" },
                              ...(!u.blockedAt ? [{ kind: "reset" as const, icon: KeyRound, label: "Сбросить пароль" }] : []),
                              u.platformRole ? { kind: "revoke" as const, icon: ShieldOff, label: "Снять роль суперадмина" } : { kind: "grant" as const, icon: ShieldCheck, label: "Сделать суперадмином" },
                            ].map((item) => (
                              <button
                                key={item.kind}
                                role="menuitem"
                                type="button"
                                onClick={() => {
                                  setMenu(null);
                                  setAction({ kind: item.kind, user: u });
                                }}
                                className="flex w-full items-center gap-2 px-3 py-2 text-left text-base text-ink hover:bg-sunken"
                              >
                                <item.icon size={16} className="text-ink-3" />
                                {item.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </div>
      )}

      <ConfirmModal
        open={!!action}
        title={t?.title ?? ""}
        description={action && t ? t.text(action.user) : ""}
        confirmLabel={t?.confirm ?? ""}
        danger={t?.danger}
        withReason={t?.reason}
        busy={run.isPending}
        onClose={() => setAction(null)}
        onConfirm={(reason) => action && run.mutate({ a: action, reason })}
      />
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <Suspense>
      <UsersTable />
    </Suspense>
  );
}
