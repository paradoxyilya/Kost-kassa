"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { Mail, RefreshCw } from "lucide-react";
import { Badge, Button, EmptyState, Skeleton, StatusDot, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { errorText } from "@/lib/admin";
import { api } from "@/lib/api";

interface Health {
  db: { ok: boolean; latencyMs?: number; error?: string };
  redis: { configured: boolean; ok: boolean; latencyMs?: number; error?: string };
  queues: { name: string; waiting: number; active: number; failed: number }[];
  queuesNote: string;
  smtp: { configured: boolean; host: string | null; port: number | null; secure?: boolean; user: string | null; from: string; devMailbox: boolean };
  captcha: { version: string; testKeys: boolean };
  nationalCatalog: { url: string; apiKey: boolean };
  env: string;
}

function Row({ label, tone, value, hint }: { label: string; tone: "ok" | "warn" | "bad" | "neutral"; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <li className="grid gap-1 border-b border-line py-3 last:border-0 sm:grid-cols-[220px_1fr]">
      <StatusDot tone={tone}>
        <span className="font-medium text-ink">{label}</span>
      </StatusDot>
      <span className="text-base text-ink-2">
        {value}
        {hint && <span className="block text-sm text-ink-3">{hint}</span>}
      </span>
    </li>
  );
}

export default function AdminSystemPage() {
  const toast = useToast();
  const q = useQuery({ queryKey: ["admin", "health"], queryFn: () => api<Health>("/admin/health"), refetchInterval: 15_000 });
  const test = useMutation({
    mutationFn: () => api<{ sentTo: string }>("/admin/smtp/test", { method: "POST" }),
    onSuccess: (r) => toast({ tone: "ok", title: "Тестовое письмо отправлено", description: r.sentTo }),
    onError: (e) => toast({ tone: "bad", title: "Письмо не ушло", description: errorText(e) }),
  });

  if (q.isError) {
    return (
      <EmptyState title="Не получилось проверить систему" action={<Button onClick={() => void q.refetch()}>Повторить</Button>}>
        {errorText(q.error)}
      </EmptyState>
    );
  }
  const h = q.data;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Система"
        sub={h ? `Окружение: ${h.env} · обновляется каждые 15 секунд` : " "}
        actions={
          <Button icon={<RefreshCw size={16} />} onClick={() => void q.refetch()} disabled={q.isFetching}>
            Проверить
          </Button>
        }
      />
      {!h ? (
        <Skeleton className="h-72" />
      ) : (
        <>
          <Section title="Сервисы">
            <ul>
              <Row label="PostgreSQL" tone={h.db.ok ? "ok" : "bad"} value={h.db.ok ? `работает · ответ ${h.db.latencyMs} мс` : `недоступна: ${h.db.error}`} />
              <Row
                label="Redis"
                tone={h.redis.ok ? "ok" : h.redis.configured ? "bad" : "neutral"}
                value={h.redis.ok ? `работает · ответ ${h.redis.latencyMs} мс` : h.redis.configured ? `недоступен: ${h.redis.error}` : "не подключён"}
                hint={!h.redis.ok ? "Нужен для очередей BullMQ (фискализация, рассылки). Сейчас без него ничего не ломается." : undefined}
              />
              <Row
                label="Очереди BullMQ"
                tone="neutral"
                value={
                  h.queues.length ? (
                    h.queues.map((x) => (
                      <span key={x.name} className="block">
                        {x.name}: ждут {x.waiting}, в работе {x.active}, ошибок {x.failed}
                      </span>
                    ))
                  ) : (
                    "очередей нет"
                  )
                }
                hint={h.queues.length ? undefined : h.queuesNote}
              />
            </ul>
          </Section>

          <Section
            title="Интеграции"
            aside={
              <Button size="sm" icon={<Mail size={14} />} onClick={() => test.mutate()} disabled={test.isPending || !h.smtp.configured}>
                {test.isPending ? "Отправляем…" : "Тестовое письмо себе"}
              </Button>
            }
          >
            <ul>
              <Row
                label="Почта (SMTP)"
                tone={h.smtp.configured ? "ok" : "warn"}
                value={h.smtp.configured ? `${h.smtp.host}:${h.smtp.port}${h.smtp.secure ? " (TLS)" : ""} · ${h.smtp.user ?? "без логина"}` : "не настроена — коды пишутся в лог сервера"}
                hint={
                  <>
                    Отправитель: {h.smtp.from}. Меняется в <span className="code">apps/api/.env</span> (SMTP_URL, MAIL_FROM) — пароль почты в базе не хранится.
                    {h.smtp.devMailbox && <span className="block text-bad">Включён публичный тестовый ящик /dev/mail — выключите DEV_MAILBOX.</span>}
                  </>
                }
              />
              <Row
                label="Капча reCAPTCHA"
                tone={h.captcha.testKeys ? "warn" : "ok"}
                value={
                  <>
                    {h.captcha.version === "v3" ? "v3, невидимая проверка" : "v2, галочка"} {h.captcha.testKeys && <Badge tone="warn">тестовые ключи — пропускают всех</Badge>}
                  </>
                }
              />
              <Row label="Национальный каталог" tone="ok" value={`${h.nationalCatalog.url}${h.nationalCatalog.apiKey ? " · ключ портала nationalcatalog.kz задан" : " · открытый поиск, без ключа"}`} />
              <Row label="ОФД" tone="neutral" value="Тестовый ОФД (mock)" hint="Задержка и доля отказов настраиваются в «Настройки и справочники». Реальные ОФД подключаются на этапе 4." />
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
