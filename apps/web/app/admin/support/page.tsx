"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Bot, CheckCircle2, Headset, MessagesSquare, User } from "lucide-react";
import { Badge, Button, cn, EmptyState, SearchInput, Segmented, Skeleton, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { errorText, fmtDate, Pagination, type Paged } from "@/lib/admin";
import { api } from "@/lib/api";

type SupportStatus = "WAITING" | "OPEN" | "CLOSED";
type Filter = "active" | "WAITING" | "OPEN" | "CLOSED" | "all";

interface Row {
  id: string;
  title: string;
  supportStatus: SupportStatus;
  supportRequestedAt: string | null;
  updatedAt: string;
  operatorName: string | null;
  unread: number;
  user: { id: string; email: string; fullName: string };
  organization: { id: string; name: string } | null;
  lastMessage: { role: "USER" | "OPERATOR"; content: string; createdAt: string } | null;
}
interface Details {
  id: string;
  title: string;
  supportStatus: SupportStatus;
  supportRequestedAt: string | null;
  supportClosedAt: string | null;
  createdAt: string;
  user: { id: string; email: string; fullName: string; phone: string | null; locale: string };
  organization: { id: string; name: string; bin: string | null } | null;
  messages: { id: string; role: "USER" | "ASSISTANT" | "OPERATOR"; content: string; support: boolean; authorName: string | null; page: string | null; error: string | null; createdAt: string }[];
}

const STATUS: Record<SupportStatus, { label: string; tone: "warn" | "ok" | "neutral" }> = {
  WAITING: { label: "Ждёт оператора", tone: "warn" },
  OPEN: { label: "В работе", tone: "ok" },
  CLOSED: { label: "Закрыто", tone: "neutral" },
};
/** Список и открытая переписка обновляются сами: новые обращения и ответы пользователей видны без перезагрузки. */
const POLL_LIST_MS = 10_000;
const POLL_CHAT_MS = 4000;

function minutesAgo(iso: string | null) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 1 ? "только что" : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.floor(m / 60)} ч назад` : fmtDate(iso, true);
}

function Chat({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const conv = useQuery({ queryKey: ["admin", "support", id], queryFn: () => api<Details>(`/admin/support/${id}`), refetchInterval: POLL_CHAT_MS });
  const d = conv.data;

  const reply = useMutation({
    mutationFn: (message: string) => api<Details>(`/admin/support/${id}/messages`, { body: { message } }),
    onSuccess: (v) => {
      qc.setQueryData(["admin", "support", id], v);
      setText("");
      void qc.invalidateQueries({ queryKey: ["admin", "support-list"] });
      void qc.invalidateQueries({ queryKey: ["admin", "support-counts"] });
    },
    onError: (e) => toast({ tone: "bad", title: "Сообщение не отправлено", description: errorText(e) }),
  });
  const close = useMutation({
    mutationFn: () => api<Details>(`/admin/support/${id}/close`, { method: "POST" }),
    onSuccess: (v) => {
      qc.setQueryData(["admin", "support", id], v);
      void qc.invalidateQueries({ queryKey: ["admin", "support-list"] });
      void qc.invalidateQueries({ queryKey: ["admin", "support-counts"] });
      toast({ tone: "ok", title: "Обращение закрыто" });
    },
    onError: (e) => toast({ tone: "bad", title: "Не получилось закрыть", description: errorText(e) }),
  });

  const count = d?.messages.length ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);
  // Открыли переписку — она прочитана: обновляем счётчики в списке и меню.
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["admin", "support-list"] });
    void qc.invalidateQueries({ queryKey: ["admin", "support-counts"] });
  }, [id, count, qc]);

  const send = () => {
    const message = text.trim();
    if (message && !reply.isPending) reply.mutate(message);
  };

  if (conv.isError) return <EmptyState title="Не получилось открыть обращение">{errorText(conv.error)}</EmptyState>;
  if (!d) return <Skeleton className="h-96" />;

  return (
    <div className="flex h-[calc(100dvh-200px)] min-h-[480px] flex-col rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3">
        <button type="button" onClick={onBack} className="-ml-1 flex size-8 items-center justify-center rounded-md text-ink-2 hover:bg-sunken lg:hidden" aria-label="К списку">
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-md font-semibold text-ink">{d.user.fullName || d.user.email}</h2>
            <Badge tone={STATUS[d.supportStatus].tone} dot>
              {STATUS[d.supportStatus].label}
            </Badge>
          </div>
          <p className="mt-0.5 text-sm text-ink-2">
            {d.user.email}
            {d.user.phone ? ` · ${d.user.phone}` : ""}
            {d.organization && (
              <>
                {" · "}
                <Link href={`/admin/organizations/${d.organization.id}`} className="text-ink hover:underline">
                  {d.organization.name}
                </Link>
              </>
            )}
            {d.supportRequestedAt ? ` · позвал оператора ${minutesAgo(d.supportRequestedAt)}` : ""}
          </p>
        </div>
        {d.supportStatus !== "CLOSED" && (
          <Button variant="secondary" size="sm" icon={<CheckCircle2 size={16} />} onClick={() => close.mutate()} disabled={close.isPending}>
            Закрыть обращение
          </Button>
        )}
      </header>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <ul className="flex flex-col gap-3">
          {d.messages.map((m, i) => {
            // Граница между перепиской с ИИ и с оператором.
            const startsSupport = m.support && !d.messages[i - 1]?.support;
            return (
              <li key={m.id} className="flex flex-col gap-3">
                {startsSupport && (
                  <div className="flex items-center gap-3 text-xs text-ink-3">
                    <span className="h-px flex-1 bg-line" />
                    Пользователь позвал оператора
                    <span className="h-px flex-1 bg-line" />
                  </div>
                )}
                <div className={cn("flex max-w-[85%] flex-col", m.role === "OPERATOR" ? "self-end items-end" : "self-start")}>
                  <span className="mb-1 flex items-center gap-1 text-xs text-ink-3">
                    {m.role === "USER" ? <User size={12} /> : m.role === "OPERATOR" ? <Headset size={12} /> : <Bot size={12} />}
                    {m.role === "USER" ? "Пользователь" : m.role === "OPERATOR" ? (m.authorName ?? "Поддержка") : "ИИ-помощник"} · {fmtDate(m.createdAt, true)}
                    {m.page ? ` · ${m.page}` : ""}
                  </span>
                  <div
                    className={cn(
                      "rounded-2xl px-3.5 py-2 text-base whitespace-pre-wrap",
                      m.role === "OPERATOR" ? "rounded-br-md bg-accent text-on-accent" : m.role === "USER" ? "rounded-bl-md border border-line-strong bg-surface text-ink" : "rounded-bl-md bg-sunken text-ink-2",
                    )}
                  >
                    {m.content || (m.error ? "" : "—")}
                    {m.error && <span className="block text-sm text-bad">Ошибка ИИ: {m.error}</span>}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <form
        className="flex items-end gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          id="support-reply"
          rows={2}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={d.supportStatus === "CLOSED" ? "Ответ снова откроет обращение" : "Ответ пользователю · Enter — отправить, Shift+Enter — новая строка"}
          aria-label="Ответ пользователю"
          className="max-h-40 min-h-12 flex-1 resize-y rounded-md border border-line-strong bg-bg px-3 py-2 text-base text-ink outline-none focus:border-accent-ink"
        />
        <button type="submit" disabled={!text.trim() || reply.isPending} aria-label="Отправить" className="flex size-11 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-40">
          <ArrowUp size={18} />
        </button>
      </form>
    </div>
  );
}

export default function SupportPage() {
  const [filter, setFilter] = useState<Filter>("active");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => setPage(1), [filter, q]);

  const params = new URLSearchParams({ status: filter, page: String(page), pageSize: "30", ...(q.trim() ? { q: q.trim() } : {}) });
  const list = useQuery({ queryKey: ["admin", "support-list", filter, q, page], queryFn: () => api<Paged<Row>>(`/admin/support?${params}`), placeholderData: keepPreviousData, refetchInterval: POLL_LIST_MS });
  const counts = useQuery({ queryKey: ["admin", "support-counts"], queryFn: () => api<{ waiting: number; unanswered: number }>("/admin/support/counts"), refetchInterval: POLL_LIST_MS });

  const sub = counts.data ? `Ждут оператора: ${counts.data.waiting} · без ответа: ${counts.data.unanswered}` : "Чат с пользователями, которым не помог ИИ-помощник";

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Поддержка" sub={sub} />
      <div className="grid gap-4 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <section className={cn("flex min-w-0 flex-col gap-3", open && "hidden lg:flex")}>
          <Segmented
            block
            value={filter}
            onChange={setFilter}
            options={[
              { value: "active", label: "Активные" },
              { value: "WAITING", label: "Ждут" },
              { value: "CLOSED", label: "Закрытые" },
              { value: "all", label: "Все" },
            ]}
          />
          <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Почта, имя или тема" />
          {list.isError ? (
            <EmptyState title="Не получилось загрузить">{errorText(list.error)}</EmptyState>
          ) : !list.data ? (
            <Skeleton className="h-64" />
          ) : list.data.items.length === 0 ? (
            <EmptyState icon={<MessagesSquare size={24} />} title={filter === "active" || filter === "WAITING" ? "Новых обращений нет" : "Обращений нет"}>
              Когда ИИ-помощник не поможет, пользователь нажмёт «Позвать оператора» — обращение появится здесь.
            </EmptyState>
          ) : (
            <>
              <ul className="flex flex-col gap-1">
                {list.data.items.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(r.id)}
                      className={cn("flex w-full flex-col gap-1 rounded-md border px-3 py-2.5 text-left transition-colors", r.id === open ? "border-accent-ink bg-accent-soft" : "border-transparent hover:bg-sunken")}
                    >
                      <span className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-base font-medium text-ink">{r.user.fullName || r.user.email}</span>
                        {r.unread > 0 && <span className="tnum flex min-w-5 items-center justify-center rounded-full bg-bad px-1.5 text-xs font-semibold text-white">{r.unread}</span>}
                        <Badge tone={STATUS[r.supportStatus].tone} dot>
                          {STATUS[r.supportStatus].label}
                        </Badge>
                      </span>
                      <span className="truncate text-sm text-ink-2">
                        {r.lastMessage ? `${r.lastMessage.role === "OPERATOR" ? "Вы: " : ""}${r.lastMessage.content}` : r.title}
                      </span>
                      <span className="text-xs text-ink-3">
                        {r.organization?.name ?? "без компании"} · {minutesAgo(r.updatedAt)}
                        {r.operatorName ? ` · ${r.operatorName}` : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />
            </>
          )}
        </section>

        <section className={cn("min-w-0", !open && "hidden lg:block")}>
          {open ? (
            <Chat key={open} id={open} onBack={() => setOpen(null)} />
          ) : (
            <div className="flex h-full min-h-80 items-center justify-center rounded-lg border border-dashed border-line-strong p-8 text-center text-base text-ink-2">Выберите обращение слева, чтобы прочитать переписку и ответить.</div>
          )}
        </section>
      </div>
    </div>
  );
}
