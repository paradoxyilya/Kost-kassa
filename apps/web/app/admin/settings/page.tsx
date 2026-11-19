"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { okedSchema, systemSettingsSchema, type SystemSettings } from "@kassa/shared";
import { Button, EmptyState, Field, IconButton, Input, Modal, SearchInput, Skeleton, Switch, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { ConfirmModal, errorText, Pagination, type Paged } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";

interface Oked {
  code: string;
  name: string;
  isActive: boolean;
}

function SettingsForm({ initial }: { initial: SystemSettings }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [s, setS] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);

  const save = useMutation({
    mutationFn: (value: SystemSettings) => api<SystemSettings>("/admin/settings", { method: "PUT", body: value }),
    onSuccess: (v) => {
      qc.setQueryData(["admin", "settings"], v);
      toast({ tone: "ok", title: "Настройки сохранены", description: "Действуют сразу, без перезапуска." });
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fields);
      toast({ tone: "bad", title: "Не сохранилось", description: errorText(e) });
    },
  });

  const submit = () => {
    const parsed = systemSettingsSchema.safeParse(s);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[i.path.join(".")] ??= i.message;
      return setErrors(next);
    }
    setErrors({});
    save.mutate(parsed.data);
  };

  return (
    <div className="flex flex-col gap-8">
      <Section title="Регистрация и пробный период">
        <div className="flex max-w-xl flex-col gap-5">
          <Switch checked={s.registrationOpen} onChange={(v) => setS({ ...s, registrationOpen: v })} label="Регистрация новых компаний открыта" hint="Если выключить, форма регистрации вернёт «регистрация временно закрыта». Вход работает." />
          <Switch checked={s.moderateNewOrganizations} onChange={(v) => setS({ ...s, moderateNewOrganizations: v })} label="Модерация новых компаний" hint="Новые компании получают статус «На модерации» и попадают в уведомления админ-панели." />
          <Field label="Пробный период, дней" error={errors.trialDays} hint="Для новых компаний. Уже созданным не меняется.">
            <Input numeric inputMode="numeric" className="w-32" value={String(s.trialDays)} onChange={(e) => setS({ ...s, trialDays: Number(e.target.value.replace(/\D/g, "").slice(0, 3)) || 0 })} />
          </Field>
          <Field label="Объявление для всех пользователей" optional error={errors.announcement} hint="Плашка в кабинете каждой компании. Пусто — объявления нет.">
            <Input value={s.announcement} maxLength={300} placeholder="Например: 20 ноября с 23:00 до 23:30 — плановые работы" onChange={(e) => setS({ ...s, announcement: e.target.value })} />
          </Field>
        </div>
      </Section>

      <Section title="Налоговые режимы РК" aside="что предлагать при регистрации">
        <ul className="max-w-3xl">
          {s.taxRegimes.map((r, i) => (
            <li key={r.value} className="grid items-center gap-3 border-b border-line py-3 last:border-0 sm:grid-cols-[160px_1fr_auto]">
              <span className="code text-sm text-ink-3">{r.value}</span>
              <Input
                aria-label={`Название режима ${r.value}`}
                value={r.label}
                invalid={!!errors[`taxRegimes.${i}.label`]}
                onChange={(e) => setS({ ...s, taxRegimes: s.taxRegimes.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
              />
              <Switch checked={r.enabled} onChange={(v) => setS({ ...s, taxRegimes: s.taxRegimes.map((x, j) => (j === i ? { ...x, enabled: v } : x)) })} label="Доступен" />
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Тестовый ОФД" aside="для проверки офлайн-режима кассы">
        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          <Field label="Задержка ответа, мс" error={errors["ofdMock.latencyMs"]}>
            <Input numeric inputMode="numeric" value={String(s.ofdMock.latencyMs)} onChange={(e) => setS({ ...s, ofdMock: { ...s.ofdMock, latencyMs: Number(e.target.value.replace(/\D/g, "").slice(0, 5)) || 0 } })} />
          </Field>
          <Field label="Доля отказов, %" error={errors["ofdMock.failRatePct"]}>
            <Input numeric inputMode="numeric" value={String(s.ofdMock.failRatePct)} onChange={(e) => setS({ ...s, ofdMock: { ...s.ofdMock, failRatePct: Number(e.target.value.replace(/\D/g, "").slice(0, 3)) || 0 } })} />
          </Field>
        </div>
        <p className="mt-2 text-sm text-ink-3">Применится, когда касса начнёт отправлять чеки в ОФД (этап 4).</p>
      </Section>

      <div className="sticky bottom-0 -mx-4 flex items-center gap-3 border-t border-line bg-bg px-4 py-3 sm:-mx-8 sm:px-8">
        <Button variant="primary" onClick={submit} disabled={!dirty || save.isPending}>
          {save.isPending ? "Сохраняем…" : "Сохранить настройки"}
        </Button>
        {dirty && (
          <Button variant="ghost" onClick={() => setS(initial)}>
            Отменить изменения
          </Button>
        )}
      </div>
    </div>
  );
}

function OkedDirectory() {
  const toast = useToast();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<Oked | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [remove, setRemove] = useState<Oked | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [search]);

  const list = useQuery({ queryKey: ["admin", "oked", search, page], queryFn: () => api<Paged<Oked>>(`/admin/oked?page=${page}${search ? `&q=${encodeURIComponent(search)}` : ""}`), placeholderData: keepPreviousData });

  const save = useMutation({
    mutationFn: (v: Oked) => api("/admin/oked", { method: "PUT", body: v }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "oked"] });
      toast({ tone: "ok", title: "Код ОКЭД сохранён" });
      setEdit(null);
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fields);
      toast({ tone: "bad", title: "Не сохранилось", description: errorText(e) });
    },
  });
  const del = useMutation({
    mutationFn: (code: string) => api(`/admin/oked/${code}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "oked"] });
      setRemove(null);
      toast({ tone: "ok", title: "Код удалён" });
    },
    onError: (e) => toast({ tone: "bad", title: "Не удалилось", description: errorText(e) }),
  });

  const submit = () => {
    if (!edit) return;
    const parsed = okedSchema.safeParse(edit);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    if (isNew && list.data?.items.some((x) => x.code === parsed.data.code)) return setErrors({ code: "Такой код уже есть" });
    save.mutate(parsed.data);
  };

  return (
    <Section
      title="Справочник ОКЭД"
      aside={
        <Button
          size="sm"
          icon={<Plus size={14} />}
          onClick={() => {
            setErrors({});
            setIsNew(true);
            setEdit({ code: "", name: "", isActive: true });
          }}
        >
          Код
        </Button>
      }
    >
      <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Код или название" className="mb-3 w-full sm:w-80" />
      {!list.data ? (
        <Skeleton className="h-40" />
      ) : list.data.items.length === 0 ? (
        <EmptyState title="Кодов не найдено" />
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th className="w-24">Код</Th>
                  <Th>Вид деятельности</Th>
                  <Th className="w-32">При регистрации</Th>
                  <Th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((o) => (
                  <Tr
                    key={o.code}
                    interactive
                    onClick={() => {
                      setErrors({});
                      setIsNew(false);
                      setEdit(o);
                    }}
                  >
                    <Td className="code">{o.code}</Td>
                    <Td className={o.isActive ? "text-ink" : "text-ink-3 line-through"}>{o.name}</Td>
                    <Td className="text-ink-2">{o.isActive ? "предлагается" : "скрыт"}</Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      <IconButton label={`Удалить ${o.code}`} onClick={() => setRemove(o)}>
                        <Trash2 size={16} />
                      </IconButton>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
        </>
      )}

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={isNew ? "Новый код ОКЭД" : `ОКЭД ${edit?.code}`}
        size="sm"
        footer={
          <>
            <Button onClick={() => setEdit(null)}>Отмена</Button>
            <Button variant="primary" onClick={submit} disabled={save.isPending}>
              Сохранить
            </Button>
          </>
        }
      >
        {edit && (
          <div className="flex flex-col gap-4">
            <Field label="Код" error={errors.code} hint="5 цифр">
              <Input className="code" inputMode="numeric" maxLength={5} disabled={!isNew} value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.replace(/\D/g, "") })} />
            </Field>
            <Field label="Вид деятельности" error={errors.name}>
              <Input value={edit.name} maxLength={300} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Switch checked={edit.isActive} onChange={(v) => setEdit({ ...edit, isActive: v })} label="Предлагать при регистрации" />
          </div>
        )}
      </Modal>
      <ConfirmModal
        open={!!remove}
        title={`Удалить код ${remove?.code}?`}
        description="Компании, у которых он уже указан, сохранят свой код в реквизитах. Скрыть код без удаления можно переключателем в карточке."
        confirmLabel="Удалить"
        danger
        busy={del.isPending}
        onClose={() => setRemove(null)}
        onConfirm={() => remove && del.mutate(remove.code)}
      />
    </Section>
  );
}

export default function AdminSettingsPage() {
  const q = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<SystemSettings>("/admin/settings") });
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Настройки и справочники" sub="Меняются на лету, без пересборки и перезапуска" />
      {q.isError ? (
        <EmptyState title="Не получилось загрузить" action={<Button onClick={() => void q.refetch()}>Повторить</Button>}>
          {errorText(q.error)}
        </EmptyState>
      ) : !q.data ? (
        <Skeleton className="h-96" />
      ) : (
        <SettingsForm key={JSON.stringify(q.data)} initial={q.data} />
      )}
      <OkedDirectory />
    </div>
  );
}
