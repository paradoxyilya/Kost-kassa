import { Injectable } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { assistantProvider, type SystemSettings } from "@kassa/shared";

export type LlmStreamParams = Anthropic.Beta.Messages.MessageCreateParamsStreaming extends infer P ? Omit<P, "stream"> : never;
type Event = Anthropic.Beta.Messages.BetaRawMessageStreamEvent;
type Final = Anthropic.Beta.Messages.BetaMessage;
type AssistantSettings = SystemSettings["assistant"];

/** Поток ответа модели — то, что нужно сервису: события, итоговое сообщение, отмена. */
export interface LlmStream extends AsyncIterable<Event> {
  finalMessage(): Promise<Final>;
  abort(): void;
}

const TIMEOUT_MS = 90_000;
/** Сколько ждать начала ответа, прежде чем переключиться на резервную модель. */
const firstByteTimeoutMs = () => Number(process.env.ASSISTANT_FIRST_BYTE_TIMEOUT_MS) || 20_000;

/** Ключ провайдера из окружения. В базе ключи не хранятся. */
function providerKey(s: Pick<AssistantSettings, "provider">): string | undefined {
  const env = assistantProvider(s.provider).keyEnv;
  return env ? process.env[env] || undefined : undefined;
}

function baseUrl(s: Pick<AssistantSettings, "provider" | "baseUrl">): string {
  return (s.provider === "custom" ? s.baseUrl : (assistantProvider(s.provider).baseUrl ?? "")).replace(/\/+$/, "");
}

/** Текст system prompt из блоков Anthropic (кэш-метки для OpenAI-совместимых сервисов не нужны). */
function systemText(system: LlmStreamParams["system"]): string {
  if (!system) return "";
  return typeof system === "string" ? system : system.map((b) => b.text).join("\n\n");
}

function messageText(content: Anthropic.Beta.Messages.BetaMessageParam["content"]): string {
  if (!content) return "";
  return typeof content === "string" ? content : content.map((b) => ("text" in b && typeof b.text === "string" ? b.text : "")).join("");
}

/** Ошибка HTTP провайдера → тот же класс ошибки SDK, что и у Claude: сервис объясняет их пользователю одинаково. */
async function httpError(res: Response): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } | string };
  const message = typeof body.error === "string" ? body.error : (body.error?.message ?? `HTTP ${res.status}`);
  return Anthropic.APIError.generate(res.status, body, message, res.headers);
}

/**
 * Поток OpenAI-совместимого /chat/completions (Gemini, Groq, OpenRouter, Ollama…), приведённый к событиям SDK Anthropic:
 * текст приходит как content_block_delta/text_delta, в конце — итог с причиной остановки и токенами.
 */
function openAiCompatibleStream(s: AssistantSettings, params: LlmStreamParams): LlmStream {
  const ctrl = new AbortController();
  let resolveFinal!: (m: Final) => void;
  let rejectFinal!: (e: unknown) => void;
  const final = new Promise<Final>((res, rej) => ((resolveFinal = res), (rejectFinal = rej)));
  final.catch(() => {}); // ошибку получит итерация; без этого — unhandled rejection

  async function* events(): AsyncGenerator<Event> {
    const key = providerKey(s);
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    /**
     * Запрос к модели. Если задан headerTimeoutMs и сервис за это время не начал отвечать — считаем модель перегруженной
     * (бесплатные тарифы под нагрузкой могут молчать минутами) и возвращаем 503, чтобы переключиться на резервную.
     */
    const request = async (model: string, headerTimeoutMs?: number): Promise<Response> => {
      const attempt = new AbortController();
      const timer = headerTimeoutMs ? setTimeout(() => attempt.abort(), headerTimeoutMs) : undefined;
      try {
        return await send(model, AbortSignal.any([ctrl.signal, timeout, attempt.signal]));
      } catch (e) {
        if (attempt.signal.aborted && !ctrl.signal.aborted && !timeout.aborted) return new Response(JSON.stringify({ error: { message: `Модель ${model} не ответила за ${headerTimeoutMs} мс` } }), { status: 503 });
        throw e;
      } finally {
        clearTimeout(timer);
      }
    };
    const send = (model: string, signal: AbortSignal) =>
      fetch(`${baseUrl(s)}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({
          model,
          max_tokens: params.max_tokens,
          stream: true,
          stream_options: { include_usage: true },
          messages: [{ role: "system", content: systemText(params.system) }, ...params.messages.map((m) => ({ role: m.role, content: messageText(m.content) }))],
        }),
        signal,
      });
    let res: Response;
    let usedModel = params.model;
    try {
      const fallback = s.fallbackModel?.trim();
      const canFallback = !!fallback && fallback !== usedModel;
      res = await request(usedModel, canFallback ? firstByteTimeoutMs() : undefined);
      // Основная модель перегружена, упёрлась в лимит или молчит, а ответ ещё не начат — пробуем запасную.
      if ((res.status === 503 || res.status === 429) && canFallback) {
        await res.body?.cancel().catch(() => {});
        usedModel = fallback!;
        res = await request(usedModel);
      }
    } catch (e) {
      const err = ctrl.signal.aborted ? new Anthropic.APIUserAbortError() : timeout.aborted ? new Anthropic.APIConnectionTimeoutError() : new Anthropic.APIConnectionError({ message: e instanceof Error ? e.message : "fetch failed", cause: e instanceof Error ? e : undefined });
      rejectFinal(err);
      throw err;
    }
    if (!res.ok || !res.body) {
      const err = await httpError(res);
      rejectFinal(err);
      throw err;
    }

    let stop: Final["stop_reason"] = "end_turn";
    const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (data === "[DONE]") continue;
          let chunk: { choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } | null; error?: { message?: string } };
          try {
            chunk = JSON.parse(data);
          } catch {
            continue;
          }
          if (chunk.error) throw Anthropic.APIError.generate(500, chunk, chunk.error.message ?? "stream error", res.headers);
          const choice = chunk.choices?.[0];
          const text = choice?.delta?.content;
          if (text) yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } as Event;
          if (choice?.finish_reason) stop = choice.finish_reason === "length" ? "max_tokens" : choice.finish_reason === "content_filter" ? "refusal" : "end_turn";
          if (chunk.usage) {
            const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
            usage.input_tokens = Math.max(0, (chunk.usage.prompt_tokens ?? 0) - cached);
            usage.cache_read_input_tokens = cached;
            usage.output_tokens = chunk.usage.completion_tokens ?? 0;
          }
        }
      }
    } catch (e) {
      const err = ctrl.signal.aborted ? new Anthropic.APIUserAbortError() : timeout.aborted ? new Anthropic.APIConnectionTimeoutError() : e;
      rejectFinal(err);
      throw err;
    }
    resolveFinal({ model: usedModel, stop_reason: stop, usage } as unknown as Final);
  }

  return { [Symbol.asyncIterator]: () => events(), finalMessage: () => final, abort: () => ctrl.abort() };
}

/**
 * Подключение к нейросети. Anthropic — через официальный SDK; остальные провайдеры — через OpenAI-совместимый протокол.
 * Отдельный провайдер Nest — чтобы в e2e-тестах подменить модель фейковым потоком.
 */
@Injectable()
export class AssistantLlm {
  private anthropic?: Anthropic;

  /** Есть ли ключ для выбранного провайдера. Ollama работает локально и ключа не требует. */
  isConfigured(s: Pick<AssistantSettings, "provider" | "baseUrl">): boolean {
    if (s.provider === "ollama") return true;
    if (s.provider === "custom") return !!s.baseUrl;
    return !!providerKey(s) || (s.provider === "anthropic" && !!process.env.ANTHROPIC_AUTH_TOKEN);
  }

  stream(s: AssistantSettings, params: LlmStreamParams): LlmStream {
    if (s.provider !== "anthropic") return openAiCompatibleStream(s, params);
    this.anthropic ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 2 });
    return this.anthropic.beta.messages.stream(params);
  }

  /** Список моделей провайдера (для выбора в админ-панели). */
  async listModels(s: Pick<AssistantSettings, "provider" | "baseUrl">): Promise<string[]> {
    const key = providerKey(s);
    const res = await fetch(`${baseUrl(s)}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw await httpError(res);
    const body = (await res.json()) as { data?: { id: string }[] };
    return (body.data ?? []).map((m) => m.id.replace(/^models\//, "")).sort();
  }
}
