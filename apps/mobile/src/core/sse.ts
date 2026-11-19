/** Одно событие Server-Sent Events: `event: <имя>` и `data: <JSON>`. */
export interface SseEvent {
  event: string;
  data: unknown;
}

/** Разбирает поток SSE, полученный целиком. Битые блоки пропускаются — показываем то, что разобрали. */
export function parseSse(text: string): SseEvent[] {
  const out: SseEvent[] = [];
  for (const block of text.split(/\r?\n\r?\n/)) {
    const event = /^event: ?(.+)$/m.exec(block)?.[1]?.trim();
    const raw = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!event || !raw) continue;
    try {
      out.push({ event, data: JSON.parse(raw) });
    } catch {
      // неполный или повреждённый блок
    }
  }
  return out;
}

/** Итог ответа ИИ из событий потока: id диалога, текст и ошибка (если сервер её прислал). */
export function assistantReply(events: SseEvent[]) {
  let conversationId: string | null = null;
  let text = "";
  let error: string | null = null;
  for (const e of events) {
    const d = e.data as Record<string, unknown> | null;
    if (e.event === "meta" && typeof d?.conversationId === "string") conversationId = d.conversationId;
    else if (e.event === "delta" && typeof d?.text === "string") text += d.text;
    else if (e.event === "error" && typeof d?.message === "string") error = d.message;
  }
  return { conversationId, text, error };
}

/** Ответ ИИ — Markdown; на телефоне показываем простым текстом без служебных символов. */
export function plainMarkdown(md: string): string {
  return md
    .replace(/```[a-z]*\n?/gi, "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|[\s(])[*_](\S[^*_]*?)[*_](?=[\s).,!?:;]|$)/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
}
