"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { memo, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, CheckCircle2, Headset, History, MessageCircleQuestion, Plus, Sparkles, Square, Trash2, X } from "lucide-react";
import { cn, IconButton } from "@kassa/ui";
import { api, ApiError, apiStream } from "@/lib/api";
import { useAssistMsg } from "@/lib/messages/assistant";

interface Msg {
  id: string;
  role: "USER" | "ASSISTANT" | "OPERATOR";
  content: string;
  error?: string | null;
  support?: boolean;
}
type SupportStatus = "WAITING" | "OPEN" | "CLOSED";
interface ConversationView {
  id: string;
  title: string;
  supportStatus: SupportStatus | null;
  operatorName: string | null;
  messages: Msg[];
}
/** Как часто проверять ответ оператора, пока окно открыто, и новые ответы, пока закрыто. */
const POLL_OPEN_MS = 4000;
const POLL_CLOSED_MS = 20_000;
interface Conversation {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
}
interface Status {
  enabled: boolean;
  configured: boolean;
  remainingToday: number;
  dailyLimit: number;
  /** Активное обращение к оператору (ждёт или идёт переписка) и сколько ответов не прочитано. */
  support: { conversationId: string; status: SupportStatus; unread: number } | null;
}

/** Подсказки по странице: ключи словаря q.<страница>.<0..2>. */
const SUGGESTIONS = { "/pos": "pos", "/stock": "stock", "/settings": "settings", default: "default" } as const;

/** Ответ помощника в Markdown. Сырой HTML не рендерится (по умолчанию в react-markdown) — защита от XSS. */
const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="assistant-md text-base leading-relaxed text-ink [&_a]:text-accent-ink [&_a]:underline [&_code]:rounded [&_code]:bg-sunken [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-sm [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-2 [&_p]:my-1 [&_pre]:my-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-sunken [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_table]:my-2 [&_table]:w-full [&_table]:text-sm [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-line [&_th]:px-2 [&_th]:py-1 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a> }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});

function Typing() {
  const { t } = useAssistMsg();
  return (
    <span className="inline-flex items-center gap-1 py-2" aria-label={t("typing")}>
      {[0, 150, 300].map((d) => (
        <span key={d} className="size-1.5 animate-bounce rounded-full bg-ink-3" style={{ animationDelay: `${d}ms` }} />
      ))}
    </span>
  );
}

/**
 * ИИ-помощник: кнопка в углу экрана и окно чата. Ответ приходит потоком (SSE) и печатается по мере генерации.
 * На телефоне окно занимает весь экран.
 */
export function AssistantWidget({ className }: { className?: string }) {
  const pathname = usePathname();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [operatorName, setOperatorName] = useState<string | null>(null);
  const [calling, setCalling] = useState(false);
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const { t, dateLocale } = useAssistMsg();

  const supportActive = supportStatus === "WAITING" || supportStatus === "OPEN";
  // Пока окно закрыто — изредка проверяем, не ответил ли оператор (значок на кнопке).
  const status = useQuery({ queryKey: ["assistant", "status"], queryFn: () => api<Status>("/assistant/status"), staleTime: 15_000, refetchInterval: open ? false : POLL_CLOSED_MS });
  const pendingSupport = status.data?.support ?? null;
  const history = useQuery({ queryKey: ["assistant", "conversations"], queryFn: () => api<Conversation[]>("/assistant/conversations"), enabled: open && view === "history" });

  const pageKey = SUGGESTIONS[(Object.keys(SUGGESTIONS) as (keyof typeof SUGGESTIONS)[]).find((k) => pathname === k || pathname.startsWith(k + "/")) ?? "default"];
  const suggestions = ([0, 1, 2] as const).map((i) => t(`q.${pageKey}.${i}`));

  // Автопрокрутка вниз — пока пользователь сам не прокрутил вверх, чтобы перечитать.
  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, streaming]);

  useEffect(() => {
    if (open && view === "chat") setTimeout(() => inputRef.current?.focus(), 50);
  }, [open, view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && open && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const applyView = (c: ConversationView) => {
    setConversationId(c.id);
    setMessages(c.messages);
    setSupportStatus(c.supportStatus);
    setOperatorName(c.operatorName);
  };

  const newChat = () => {
    abortRef.current?.abort();
    setConversationId(null);
    setMessages([]);
    setSupportStatus(null);
    setOperatorName(null);
    setError("");
    setView("chat");
  };

  const openConversation = async (id: string) => {
    try {
      applyView(await api<ConversationView>(`/assistant/conversations/${id}`));
      setError("");
      setView("chat");
      stickToBottom.current = true;
      void qc.invalidateQueries({ queryKey: ["assistant", "status"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("openFailed"));
    }
  };

  // Открыли окно, а оператор уже ответил (или ждём его) — сразу показываем это обращение.
  useEffect(() => {
    if (open && !conversationId && pendingSupport) void openConversation(pendingSupport.conversationId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingSupport?.conversationId]);

  // Пока идёт переписка с оператором и окно открыто — подтягиваем новые сообщения.
  useEffect(() => {
    if (!open || view !== "chat" || !conversationId || !supportActive) return;
    const timer = setInterval(() => {
      if (sendingRef.current) return;
      api<ConversationView>(`/assistant/conversations/${conversationId}`)
        .then((c) => !sendingRef.current && c.id === conversationId && applyView(c))
        .catch(() => {});
    }, POLL_OPEN_MS);
    return () => clearInterval(timer);
  }, [open, view, conversationId, supportActive]);

  async function callOperator() {
    if (calling || streaming) return;
    const message = input.trim();
    setCalling(true);
    setError("");
    try {
      applyView(await api<ConversationView>("/assistant/support", { body: { page: pathname, ...(conversationId ? { conversationId } : {}), ...(message ? { message } : {}) } }));
      setInput("");
      stickToBottom.current = true;
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("operatorFailed"));
    } finally {
      setCalling(false);
    }
  }

  async function resolveSupport() {
    if (!conversationId) return;
    try {
      applyView(await api<ConversationView>(`/assistant/support/${conversationId}/close`, { method: "POST" }));
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("sendFailed"));
    }
  }

  /** Сообщение оператору: обычный запрос, без потока — ответ придёт при следующей проверке. */
  async function sendToOperator(message: string) {
    if (!conversationId) return;
    setInput("");
    setError("");
    stickToBottom.current = true;
    sendingRef.current = true;
    setMessages((m) => [...m, { id: `u-${Date.now()}`, role: "USER", content: message, support: true }]);
    try {
      applyView(await api<ConversationView>(`/assistant/support/${conversationId}/messages`, { body: { message } }));
    } catch (e) {
      setMessages((all) => all.filter((m) => !m.id.startsWith("u-")));
      setError(e instanceof ApiError ? e.message : t("sendFailed"));
      setInput(message);
      if (e instanceof ApiError && e.code === "support_closed") setSupportStatus("CLOSED");
    } finally {
      sendingRef.current = false;
    }
  }

  const clearAll = async () => {
    await api("/assistant/conversations", { method: "DELETE" }).catch(() => {});
    void qc.invalidateQueries({ queryKey: ["assistant", "conversations"] });
    newChat();
  };

  async function send(text: string) {
    const message = text.trim();
    if (!message || streaming) return;
    if (supportActive) return sendToOperator(message);
    setInput("");
    setError("");
    stickToBottom.current = true;
    const userMsg: Msg = { id: `u-${Date.now()}`, role: "USER", content: message };
    const botId = `a-${Date.now()}`;
    setMessages((m) => [...m, userMsg, { id: botId, role: "ASSISTANT", content: "" }]);
    setStreaming(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const patch = (fn: (m: Msg) => Msg) => setMessages((all) => all.map((m) => (m.id === botId ? fn(m) : m)));
    try {
      await apiStream(
        "/assistant/chat",
        { message, page: pathname, ...(conversationId ? { conversationId } : {}) },
        (event, data) => {
          if (event === "meta") setConversationId(data.conversationId);
          else if (event === "delta") patch((m) => ({ ...m, content: m.content + data.text }));
          else if (event === "error") patch((m) => ({ ...m, error: data.message }));
        },
        ctrl.signal,
      );
    } catch (e) {
      // Ошибка до начала ответа (лимит, выключен, нет связи): убираем пустой ответ, показываем причину.
      setMessages((all) => all.filter((m) => m.id !== botId && m.id !== userMsg.id));
      setError(e instanceof ApiError ? e.message : t("sendFailed"));
      if (!(e instanceof ApiError && e.code === "validation")) setInput(message);
      // Оператор уже подключён в другой вкладке — переключаемся на переписку с ним.
      if (e instanceof ApiError && e.code === "support_active" && conversationId) void openConversation(conversationId);
    } finally {
      setStreaming(false);
      abortRef.current = null;
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    }
  }

  const stop = () => abortRef.current?.abort();
  const s = status.data;
  const disabled = s && !s.enabled;
  const last = messages[messages.length - 1];

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={pendingSupport?.unread ? `${t("open")}. ${t("newReply")}` : t("open")}
          className={cn("fixed right-4 bottom-4 z-40 flex h-12 items-center gap-2 rounded-full bg-accent px-4 text-base font-medium text-on-accent shadow-pop transition-colors duration-150 hover:bg-accent-hover sm:right-6 sm:bottom-6", className)}
        >
          {pendingSupport ? <Headset size={20} /> : <MessageCircleQuestion size={20} />}
          <span className="hidden sm:inline">{pendingSupport ? t("supportTitle") : t("button")}</span>
          {!!pendingSupport?.unread && (
            <span className="tnum absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-bad px-1 text-xs font-semibold text-white" title={t("newReply")}>
              {pendingSupport.unread > 9 ? "9+" : pendingSupport.unread}
            </span>
          )}
        </button>
      )}

      {open && (
        <section
          role="dialog"
          aria-label={t("title")}
          className="fixed inset-0 z-50 flex flex-col bg-surface sm:inset-auto sm:right-6 sm:bottom-6 sm:h-[min(640px,calc(100dvh-48px))] sm:w-[400px] sm:rounded-xl sm:border sm:border-line-strong sm:shadow-pop"
        >
          <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
            <div className="flex min-w-0 items-center gap-2 pl-1">
              {supportStatus && view === "chat" ? <Headset size={18} className="shrink-0 text-accent-ink" /> : <Sparkles size={18} className="shrink-0 text-accent-ink" />}
              <span className="truncate text-base font-semibold text-ink">{view === "history" ? t("historyTitle") : supportStatus ? t("supportTitle") : t("title")}</span>
            </div>
            <div className="flex items-center">
              <IconButton label={t("newChat")} onClick={newChat}>
                <Plus size={18} />
              </IconButton>
              <IconButton label={view === "history" ? t("toChat") : t("history")} onClick={() => setView(view === "history" ? "chat" : "history")}>
                <History size={18} />
              </IconButton>
              <IconButton label={t("close")} onClick={() => setOpen(false)}>
                <X size={18} />
              </IconButton>
            </div>
          </header>

          {view === "history" ? (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {history.data?.length ? (
                <>
                  <ul>
                    {history.data.map((c) => (
                      <li key={c.id}>
                        <button type="button" onClick={() => void openConversation(c.id)} className={cn("w-full rounded-md px-3 py-2.5 text-left hover:bg-sunken", c.id === conversationId && "bg-sunken")}>
                          <span className="block truncate text-base text-ink">{c.title}</span>
                          <span className="block text-xs text-ink-3">
                            {new Date(c.updatedAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {t("messages", { n: c.messageCount })}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button type="button" onClick={() => void clearAll()} className="mt-3 flex items-center gap-2 px-3 py-2 text-sm text-ink-3 hover:text-bad">
                    <Trash2 size={14} />
                    {t("clear")}
                  </button>
                </>
              ) : (
                <p className="p-3 text-base text-ink-2">{history.isLoading ? t("loading") : t("noHistory")}</p>
              )}
            </div>
          ) : (
            <>
              {supportStatus && (
                <div className={cn("flex shrink-0 items-start gap-3 border-b border-line px-4 py-2.5 text-sm", supportStatus === "CLOSED" ? "bg-sunken text-ink-2" : "bg-accent-soft text-ink")}>
                  <p className="min-w-0 flex-1">
                    {supportStatus === "WAITING" ? t("waiting") : supportStatus === "OPEN" ? t("operatorOnline", { name: operatorName || t("operatorDefault") }) : t("supportClosed")}
                  </p>
                  {supportActive && (
                    <button type="button" onClick={() => void resolveSupport()} className="flex shrink-0 items-center gap-1 font-medium text-accent-ink hover:underline">
                      <CheckCircle2 size={14} />
                      {t("resolved")}
                    </button>
                  )}
                </div>
              )}
              <div
                ref={listRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                }}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
                aria-live="polite"
              >
                {messages.length === 0 && supportStatus ? null : messages.length === 0 ? (
                  <div>
                    <p className="text-base text-ink">{t("hello")}</p>
                    <div className="mt-4 flex flex-col items-start gap-2">
                      {suggestions.map((q) => (
                        <button key={q} type="button" disabled={streaming || disabled} onClick={() => void send(q)} className="rounded-full border border-line-strong px-3 py-1.5 text-left text-sm text-ink-2 transition-colors hover:border-accent-ink hover:text-ink disabled:opacity-50">
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-4">
                    {messages.map((m) =>
                      m.role === "USER" ? (
                        <li key={m.id} className="ml-8 self-end rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-base whitespace-pre-wrap text-on-accent">
                          {m.content}
                        </li>
                      ) : m.role === "OPERATOR" ? (
                        <li key={m.id} className="mr-8 self-start">
                          <span className="mb-1 flex items-center gap-1 text-xs font-medium text-ink-3">
                            <Headset size={12} />
                            {operatorName || t("operatorDefault")}
                          </span>
                          <div className="rounded-2xl rounded-bl-md border border-line-strong bg-sunken px-3.5 py-2 text-base whitespace-pre-wrap text-ink">{m.content}</div>
                        </li>
                      ) : (
                        <li key={m.id} className="mr-4">
                          {m.content ? <Markdown text={m.content} /> : !m.error && streaming && m === last ? <Typing /> : null}
                          {m.error && <p className="mt-1 rounded-md bg-bad-soft px-3 py-2 text-sm text-bad">{m.error}</p>}
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </div>

              <div className="shrink-0 border-t border-line p-3">
                {error && <p role="alert" className="mb-2 text-sm text-bad">{error}</p>}
                {disabled && !supportActive ? (
                  <p className="text-sm text-ink-2">{s?.configured ? t("off") : t("notConfigured")}</p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void send(input);
                    }}
                    className="flex items-end gap-2"
                  >
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={input}
                      maxLength={4000}
                      onChange={(e) => {
                        setInput(e.target.value);
                        e.target.style.height = "auto";
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void send(input);
                        }
                      }}
                      placeholder={supportActive ? t("operatorPlaceholder") : t("placeholder")}
                      aria-label={supportActive ? t("operatorPlaceholder") : t("question")}
                      className="max-h-36 min-h-10 flex-1 resize-none rounded-md border border-line-strong bg-bg px-3 py-2 text-base text-ink outline-none focus:border-accent-ink"
                    />
                    {streaming ? (
                      <IconButton label={t("stop")} variant="secondary" onClick={stop}>
                        <Square size={16} />
                      </IconButton>
                    ) : (
                      <button type="submit" disabled={!input.trim()} aria-label={t("send")} className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent text-on-accent transition-colors hover:bg-accent-hover disabled:opacity-40">
                        <ArrowUp size={18} />
                      </button>
                    )}
                  </form>
                )}
                {!supportActive && (
                  <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-sm text-ink-2">
                    {t("callOperatorHint")}
                    <button type="button" onClick={() => void callOperator()} disabled={calling || streaming} className="inline-flex items-center gap-1 font-medium text-accent-ink hover:underline disabled:opacity-50">
                      <Headset size={14} />
                      {t("callOperator")}
                    </button>
                  </p>
                )}
                <p className="mt-2 text-xs text-ink-3">
                  {supportActive ? (
                    t("supportDisclaimer")
                  ) : (
                    <>
                      {t("disclaimer")}
                      {s && s.enabled ? t("left", { n: s.remainingToday }) : ""}
                    </>
                  )}
                </p>
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
