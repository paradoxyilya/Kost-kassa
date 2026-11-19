"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MessagesSquare } from "lucide-react";
import { ASSISTANT_MODELS, ASSISTANT_PROVIDERS, assistantProvider, type AssistantProvider, type SystemSettings } from "@kassa/shared";
import { Badge, Button, EmptyState, Field, formatNumber, formatPercent, Input, Modal, SearchInput, Select, Skeleton, Stat, Switch, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { errorText, fmtDate, Pagination, type Paged } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";

interface Stats {
  configured: boolean;
  provider: string;
  model: string;
  keyEnv: string | null;
  questionsToday: number;
  questionsWeek: number;
  usersToday: number;
  activeSessions: number;
  conversations: number;
  errorsToday: number;
  refusalsWeek: number;
  tokensToday: { input: number; output: number; cacheRead: number; cacheWrite: number; cacheHitRatio: number };
}
interface ConvRow {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
  deletedAt: string | null;
  errors: number;
  user: { id: string; email: string; fullName: string };
  organization: { id: string; name: string } | null;
}
interface ConvDetails {
  id: string;
  title: string;
  user: { email: string; fullName: string };
  messages: { id: string; role: "USER" | "ASSISTANT"; content: string; page: string | null; model: string | null; stopReason: string | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; error: string | null; createdAt: string }[];
}

type AssistantSettings = SystemSettings["assistant"];

function SettingsForm({ all }: { all: SystemSettings }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [s, setS] = useState<AssistantSettings>(all.assistant);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(s) !== JSON.stringify(all.assistant);
  const save = useMutation({
    mutationFn: () => api<SystemSettings>("/admin/settings", { method: "PUT", body: { ...all, assistant: s } }),
    onSuccess: (v) => {
      qc.setQueryData(["admin", "settings"], v);
      setErrors({});
      toast({ tone: "ok", title: "Настройки помощника сохранены", description: "Действуют для следующих вопросов, без перезапуска." });
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k.replace(/^assistant\./, ""), v])));
      toast({ tone: "bad", title: "Не сохранилось", description: errorText(e) });
    },
  });
  const num = (v: string) => Number(v.replace(/\D/g, "").slice(0, 6)) || 0;
  const provider = assistantProvider(s.provider);
  const [models, setModels] = useState<{ models: string[]; configured: boolean; error?: string } | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const loadModels = async () => {
    setLoadingModels(true);
    try {
      const r = await api<{ models: string[]; configured: boolean; error?: string }>(`/admin/assistant/models?provider=${s.provider}${s.provider === "custom" ? `&baseUrl=${encodeURIComponent(s.baseUrl)}` : ""}`);
      setModels(r);
    } catch (e) {
      setModels({ models: [], configured: false, error: errorText(e) });
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <Section title="Настройки помощника">
      <div className="flex max-w-3xl flex-col gap-5">
        <Switch checked={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label="Помощник включён" hint="Если выключить, кнопка останется, но пользователи увидят «временно выключен»." />
        <Field label="Нейросеть" hint={provider.free ? "Бесплатно в пределах лимитов сервиса." : provider.value === "anthropic" ? "Платно — оплата за токены." : undefined}>
          <Select
            value={s.provider}
            onChange={(e) => {
              const p = assistantProvider(e.target.value as AssistantProvider);
              setS({ ...s, provider: p.value, model: p.defaultModel, fallbackModel: p.defaultFallback, baseUrl: p.value === "custom" ? s.baseUrl : "" });
              setModels(null);
            }}
          >
            {ASSISTANT_PROVIDERS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
        <p className="-mt-2 text-sm text-ink-2">
          {provider.value === "ollama" ? (
            <>
              Ключ не нужен. Установите Ollama с{" "}
              <a href={provider.keyUrl!} target="_blank" rel="noreferrer" className="text-accent-ink underline">
                ollama.com
              </a>{" "}
              и скачайте модель командой <span className="code">ollama pull {s.model || "qwen2.5:7b"}</span>. Работает без интернета, но медленнее облачных.
            </>
          ) : provider.keyEnv ? (
            <>
              Ключ: строка <span className="code">{provider.keyEnv}="…"</span> в <span className="code">apps/api/.env</span>, затем перезапуск сервера.
              {provider.keyUrl && (
                <>
                  {" "}
                  Получить ключ:{" "}
                  <a href={provider.keyUrl} target="_blank" rel="noreferrer" className="text-accent-ink underline">
                    {new URL(provider.keyUrl).host}
                  </a>
                  .
                </>
              )}
            </>
          ) : null}
        </p>
        {s.provider === "custom" && (
          <Field label="Адрес сервиса (base URL)" error={errors.baseUrl} hint="OpenAI-совместимый, например https://api.example.com/v1">
            <Input value={s.baseUrl} onChange={(e) => setS({ ...s, baseUrl: e.target.value.trim() })} placeholder="https://…/v1" />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Модель" error={errors.model ?? models?.error} hint={models?.models.length ? `Доступно моделей: ${models.models.length}` : "Нажмите «Загрузить список», чтобы выбрать из доступных"}>
            {s.provider === "anthropic" ? (
              <Select value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })}>
                {ASSISTANT_MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            ) : (
              <div className="flex gap-2">
                <Input list="assistant-models" value={s.model} onChange={(e) => setS({ ...s, model: e.target.value.trim() })} className="code" />
                <datalist id="assistant-models">
                  {(models?.models ?? []).map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
                <Button onClick={() => void loadModels()} disabled={loadingModels}>
                  {loadingModels ? "…" : "Загрузить список"}
                </Button>
              </div>
            )}
          </Field>
          {s.provider === "anthropic" ? (
            <Field label="Глубина рассуждений (effort)" hint="Заменяет temperature у современных моделей Claude. Для чата поддержки обычно хватает «Низкой».">
              <Select value={s.effort} onChange={(e) => setS({ ...s, effort: e.target.value as AssistantSettings["effort"] })}>
                <option value="low">Низкая — быстро и дёшево</option>
                <option value="medium">Средняя</option>
                <option value="high">Высокая — для сложных вопросов</option>
              </Select>
            </Field>
          ) : (
            <Field label="Резервная модель" optional error={errors.fallbackModel} hint="Отвечает, если основная перегружена или упёрлась в бесплатный лимит">
              <Input list="assistant-models" className="code" value={s.fallbackModel} onChange={(e) => setS({ ...s, fallbackModel: e.target.value.trim() })} />
            </Field>
          )}
          <Field label="Максимум токенов в ответе" error={errors.maxTokens} hint="Около 0,7 слова на токен. 4000 — с запасом.">
            <Input numeric inputMode="numeric" value={String(s.maxTokens)} onChange={(e) => setS({ ...s, maxTokens: num(e.target.value) })} />
          </Field>
          <Field label="Вопросов в сутки на пользователя" error={errors.dailyLimitPerUser}>
            <Input numeric inputMode="numeric" value={String(s.dailyLimitPerUser)} onChange={(e) => setS({ ...s, dailyLimitPerUser: num(e.target.value) })} />
          </Field>
        </div>
        <Field label="Дополнительные инструкции (системный промт)" optional error={errors.instructions} hint="Добавляются к встроенной базе знаний о Kassa. Например: тон общения, контакты поддержки, что делать при жалобах.">
          <textarea
            rows={6}
            value={s.instructions}
            maxLength={8000}
            onChange={(e) => setS({ ...s, instructions: e.target.value })}
            placeholder={"Например:\nЕсли вопрос про оплату тарифа — дай почту поддержки support@kassa.kz.\nОбращайся на «вы»."}
            className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none focus:border-accent-ink"
          />
        </Field>
        <div className="flex gap-3">
          <Button variant="primary" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? "Сохраняем…" : "Сохранить"}
          </Button>
          {dirty && (
            <Button variant="ghost" onClick={() => setS(all.assistant)}>
              Отменить
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

export default function AdminAssistantPage() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setSearch(q), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [search]);

  const stats = useQuery({ queryKey: ["admin", "assistant", "stats"], queryFn: () => api<Stats>("/admin/assistant/stats"), refetchInterval: 30_000 });
  const settings = useQuery({ queryKey: ["admin", "settings"], queryFn: () => api<SystemSettings>("/admin/settings") });
  const query = new URLSearchParams({ page: String(page), pageSize: "20", ...(search ? { q: search } : {}) });
  const list = useQuery({ queryKey: ["admin", "assistant", "list", query.toString()], queryFn: () => api<Paged<ConvRow>>(`/admin/assistant/conversations?${query}`), placeholderData: keepPreviousData });
  const conv = useQuery({ queryKey: ["admin", "assistant", "conv", open], queryFn: () => api<ConvDetails>(`/admin/assistant/conversations/${open}`), enabled: !!open });
  const d = stats.data;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="ИИ-помощник" sub={d ? `Сейчас: ${assistantProvider(d.provider as AssistantProvider).label.split(" — ")[0]} · ${d.model}` : "Чат-помощник для пользователей кабинета и кассы"} />

      {d && !d.configured && (
        <p role="alert" className="border-l-2 border-warn bg-warn-soft px-4 py-3 text-base text-ink">
          <span className="font-medium text-warn">Ключ API не задан.</span> Пользователи видят «помощник не настроен». Добавьте <span className="code">{d.keyEnv ?? "ключ"}</span> в <span className="code">apps/api/.env</span> и перезапустите сервер — или выберите ниже другую нейросеть.
        </p>
      )}

      {!d ? (
        <Skeleton className="h-20" />
      ) : (
        <div className="grid grid-cols-2 gap-y-6 border-y border-line-strong py-6 lg:grid-cols-4">
          <Stat label="Вопросов сегодня" value={formatNumber(d.questionsToday)} hint={`за неделю ${d.questionsWeek}`} className="pr-4" />
          <Stat label="Пользователей сегодня" value={formatNumber(d.usersToday)} hint={`активных диалогов ${d.activeSessions} · всего ${d.conversations}`} className="border-l border-line pl-4 sm:pl-6" />
          <Stat label="Токенов сегодня" value={formatNumber(d.tokensToday.input + d.tokensToday.cacheRead + d.tokensToday.output)} hint={`из кэша ${formatPercent(d.tokensToday.cacheHitRatio, 0)} входящих`} className="pr-4 lg:border-l lg:border-line lg:pl-6" />
          <Stat label="Ошибок сегодня" value={formatNumber(d.errorsToday)} hint={`отказов модели за неделю ${d.refusalsWeek}`} className="border-l border-line pl-4 sm:pl-6" />
        </div>
      )}

      {settings.data ? <SettingsForm key={JSON.stringify(settings.data.assistant)} all={settings.data} /> : <Skeleton className="h-64" />}

      <Section title="Диалоги пользователей" aside={list.data ? `${list.data.total}` : undefined}>
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Почта, тема или текст сообщения" className="mb-3 w-full sm:w-80" />
        {list.isError ? (
          <EmptyState title="Не получилось загрузить">{errorText(list.error)}</EmptyState>
        ) : !list.data ? (
          <Skeleton className="h-40" />
        ) : list.data.items.length === 0 ? (
          <EmptyState icon={<MessagesSquare size={24} />} title="Диалогов нет" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <thead>
                  <tr>
                    <Th>Тема</Th>
                    <Th>Пользователь</Th>
                    <Th>Компания</Th>
                    <Th align="right">Сообщ.</Th>
                    <Th>Обновлён</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((c) => (
                    <Tr key={c.id} interactive onClick={() => setOpen(c.id)}>
                      <Td className="max-w-72 truncate text-ink">{c.title}</Td>
                      <Td className="text-ink-2">{c.user.email}</Td>
                      <Td>
                        {c.organization ? (
                          <Link href={`/admin/organizations/${c.organization.id}`} onClick={(e) => e.stopPropagation()} className="text-ink hover:underline">
                            {c.organization.name}
                          </Link>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </Td>
                      <Td num>{c.messageCount}</Td>
                      <Td className="text-ink-2">{fmtDate(c.updatedAt, true)}</Td>
                      <Td className="flex gap-1">
                        {c.errors > 0 && <Badge tone="bad">ошибки: {c.errors}</Badge>}
                        {c.deletedAt && <Badge>очищен пользователем</Badge>}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
            <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
          </>
        )}
      </Section>

      <Modal open={!!open} onClose={() => setOpen(null)} side size="lg" title={conv.data?.title ?? "Диалог"} description={conv.data ? `${conv.data.user.fullName || ""} ${conv.data.user.email}` : undefined}>
        {!conv.data ? (
          <Skeleton className="h-40" />
        ) : (
          <ul className="flex flex-col gap-4">
            {conv.data.messages.map((m) => (
              <li key={m.id} className={m.role === "USER" ? "rounded-lg bg-sunken px-3 py-2" : "px-1"}>
                <p className="mb-1 text-xs text-ink-3">
                  {m.role === "USER" ? "Пользователь" : "Помощник"} · {fmtDate(m.createdAt, true)}
                  {m.page ? ` · ${m.page}` : ""}
                  {m.role === "ASSISTANT" && m.model ? ` · ${m.model} · ${m.inputTokens + m.cacheReadTokens}→${m.outputTokens} ток.${m.cacheReadTokens ? `, из кэша ${m.cacheReadTokens}` : ""}` : ""}
                  {m.stopReason && m.stopReason !== "end_turn" ? ` · ${m.stopReason}` : ""}
                </p>
                {m.content && <p className="text-base whitespace-pre-wrap text-ink">{m.content}</p>}
                {m.error && <p className="mt-1 text-sm text-bad">Ошибка: {m.error}</p>}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
