/**
 * Помощник в приложении: вопросы ИИ и, если он не помог, чат с живым оператором поддержки Kassa.
 * Ответ ИИ приходит потоком SSE, но в React Native читается целиком (пока ждём — «Помощник думает…»).
 * Пока идёт переписка с оператором, новые сообщения подтягиваются раз в 4 секунды.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSession } from "../src/session";
import { useMsg } from "../src/messages";
import { ApiError } from "../src/core/api-client";
import { assistantReply, parseSse, plainMarkdown } from "../src/core/sse";
import { ErrorText, IconBtn, radius, Screen, Txt, useColors } from "../src/ui";

type SupportStatus = "WAITING" | "OPEN" | "CLOSED";
interface Msg {
  id: string;
  role: "USER" | "ASSISTANT" | "OPERATOR";
  content: string;
  error?: string | null;
}
interface View_ {
  id: string;
  supportStatus: SupportStatus | null;
  operatorName: string | null;
  messages: Msg[];
}
interface Status {
  enabled: boolean;
  support: { conversationId: string; status: SupportStatus; unread: number } | null;
}
const POLL_MS = 4000;

export default function Assistant() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [support, setSupport] = useState<SupportStatus | null>(null);
  const [operator, setOperator] = useState<string | null>(null);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const sending = useRef(false);
  const active = support === "WAITING" || support === "OPEN";

  const apply = useCallback((v: View_) => {
    setConversationId(v.id);
    setMessages(v.messages);
    setSupport(v.supportStatus);
    setOperator(v.operatorName);
  }, []);

  // При открытии: если уже есть обращение к оператору — сразу показываем его.
  useEffect(() => {
    s.client
      .request<Status>("/assistant/status")
      .then(async (st) => {
        setAiEnabled(st.enabled);
        if (st.support) apply(await s.client.request<View_>(`/assistant/conversations/${st.support.conversationId}`));
      })
      .catch(setError);
  }, [s.client, apply]);

  useEffect(() => {
    if (!active || !conversationId) return;
    const timer = setInterval(() => {
      if (sending.current) return;
      s.client
        .request<View_>(`/assistant/conversations/${conversationId}`)
        .then((v) => !sending.current && apply(v))
        .catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [active, conversationId, s.client, apply]);

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
  }, [messages.length, busy]);

  async function ask(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setBusy(true);
    sending.current = true;
    setMessages((all) => [...all, { id: `u-${Date.now()}`, role: "USER", content: message }]);
    try {
      if (active && conversationId) {
        apply(await s.client.request<View_>(`/assistant/support/${conversationId}/messages`, { body: { message } }));
      } else {
        const raw = await s.client.requestText("/assistant/chat", { body: { message, page: "/mobile", ...(conversationId ? { conversationId } : {}) }, timeoutMs: 120_000 });
        const reply = assistantReply(parseSse(raw));
        if (reply.conversationId) setConversationId(reply.conversationId);
        setMessages((all) => [...all, { id: `a-${Date.now()}`, role: "ASSISTANT", content: reply.text, error: reply.error }]);
      }
    } catch (e) {
      setMessages((all) => all.filter((x) => !x.id.startsWith("u-") || x.content !== message));
      setInput(message);
      setError(e);
      // Оператор уже подключился (например, с сайта) — переключаемся на переписку с ним.
      if (e instanceof ApiError && e.code === "support_active" && conversationId) apply(await s.client.request<View_>(`/assistant/conversations/${conversationId}`));
      if (e instanceof ApiError && e.code === "support_closed") setSupport("CLOSED");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function callOperator() {
    if (busy) return;
    const message = input.trim();
    setBusy(true);
    setError(null);
    try {
      apply(await s.client.request<View_>("/assistant/support", { body: { page: "/mobile", ...(conversationId ? { conversationId } : {}), ...(message ? { message } : {}) } }));
      setInput("");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function resolve() {
    if (!conversationId) return;
    try {
      apply(await s.client.request<View_>(`/assistant/support/${conversationId}/close`, { method: "POST" }));
    } catch (e) {
      setError(e);
    }
  }

  const newChat = () => {
    setConversationId(null);
    setMessages([]);
    setSupport(null);
    setOperator(null);
    setError(null);
  };

  const canAskAi = aiEnabled || active;
  const banner = support === "WAITING" ? m("as.waiting") : support === "OPEN" ? m("as.online", { name: operator || m("as.operator") }) : support === "CLOSED" ? m("as.closed") : null;

  return (
    <Screen
      title={support ? m("as.supportTitle") : m("as.title")}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      right={<IconBtn icon="add" label={m("as.newChat")} onPress={newChat} />}
      scroll={false}
      padded={false}
      footer={
        <View style={{ gap: 8 }}>
          <ErrorText error={error} />
          {canAskAi ? (
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <TextInput
                value={input}
                onChangeText={setInput}
                placeholder={active ? m("as.operatorPlaceholder") : m("as.placeholder")}
                placeholderTextColor={c.ink3}
                multiline
                maxLength={4000}
                accessibilityLabel={active ? m("as.operatorPlaceholder") : m("as.placeholder")}
                style={{ flex: 1, minHeight: 48, maxHeight: 140, borderRadius: radius.m, borderWidth: 1, borderColor: c.lineStrong, backgroundColor: c.sunken, color: c.ink, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 }}
              />
              <IconBtn icon="arrow-up" label={m("as.send")} tone="accent" disabled={busy || !input.trim()} onPress={() => void ask(input)} />
            </View>
          ) : (
            <Txt muted size={14}>
              {m("as.off")}
            </Txt>
          )}
          {!active && (
            <Pressable accessibilityRole="button" onPress={() => void callOperator()} disabled={busy} style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Txt muted size={14}>
                {m("as.callHint")}
              </Txt>
              <Ionicons name="headset-outline" size={16} color={c.accentInk} />
              <Txt color={c.accentInk} weight="700" size={14}>
                {m("as.call")}
              </Txt>
            </Pressable>
          )}
          <Txt faint size={12}>
            {active ? m("as.supportDisclaimer") : m("as.disclaimer")}
          </Txt>
        </View>
      }
    >
      {!!banner && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: support === "CLOSED" ? c.sunken : c.accentSoft, borderBottomWidth: 1, borderBottomColor: c.line }}>
          <Txt size={14} style={{ flex: 1 }}>
            {banner}
          </Txt>
          {active && (
            <Pressable accessibilityRole="button" onPress={() => void resolve()} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="checkmark-circle-outline" size={16} color={c.accentInk} />
              <Txt color={c.accentInk} weight="700" size={14}>
                {m("as.resolved")}
              </Txt>
            </Pressable>
          )}
        </View>
      )}
      <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled">
        {messages.length === 0 && !support && (
          <View style={{ gap: 12 }}>
            <Txt>{m("as.hello")}</Txt>
            {canAskAi &&
              (["as.q0", "as.q1", "as.q2"] as const).map((k) => (
                <Pressable key={k} accessibilityRole="button" onPress={() => void ask(m(k))} style={{ alignSelf: "flex-start", borderWidth: 1, borderColor: c.lineStrong, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
                  <Txt muted size={14}>
                    {m(k)}
                  </Txt>
                </Pressable>
              ))}
          </View>
        )}
        {messages.map((msg) =>
          msg.role === "USER" ? (
            <View key={msg.id} style={{ alignSelf: "flex-end", maxWidth: "85%", backgroundColor: c.accent, borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 9 }}>
              <Txt color={c.onAccent} selectable>
                {msg.content}
              </Txt>
            </View>
          ) : msg.role === "OPERATOR" ? (
            <View key={msg.id} style={{ alignSelf: "flex-start", maxWidth: "85%", gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Ionicons name="headset-outline" size={12} color={c.ink3} />
                <Txt faint size={12}>
                  {operator || m("as.operator")}
                </Txt>
              </View>
              <View style={{ backgroundColor: c.sunken, borderWidth: 1, borderColor: c.lineStrong, borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 9 }}>
                <Txt selectable>{msg.content}</Txt>
              </View>
            </View>
          ) : (
            <View key={msg.id} style={{ alignSelf: "flex-start", maxWidth: "92%", gap: 6 }}>
              {!!msg.content && <Txt selectable>{plainMarkdown(msg.content)}</Txt>}
              {!!msg.error && (
                <View style={{ backgroundColor: c.badSoft, borderRadius: radius.s, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Txt color={c.bad} size={14}>
                    {msg.error}
                  </Txt>
                </View>
              )}
            </View>
          ),
        )}
        {busy && !active && (
          <Txt faint size={14}>
            {m("as.typing")}
          </Txt>
        )}
      </ScrollView>
    </Screen>
  );
}
