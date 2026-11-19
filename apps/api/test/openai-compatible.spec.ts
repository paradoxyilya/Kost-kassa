import Anthropic from "@anthropic-ai/sdk";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { DEFAULT_SYSTEM_SETTINGS } from "@kassa/shared";
import { AssistantLlm } from "../src/modules/assistant/assistant-llm";

/**
 * Адаптер OpenAI-совместимых нейросетей (Gemini, Groq, OpenRouter, Ollama) против локального сервера,
 * который отвечает так же, как они: SSE-чанки chat.completion.chunk, usage в последнем чанке, [DONE].
 */
describe("OpenAI-совместимый провайдер помощника", () => {
  let server: Server;
  let baseUrl: string;
  let lastBody: any;
  let lastAuth: string | undefined;
  let mode: "ok" | "rate_limit" | "length" = "ok";

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        lastAuth = req.headers.authorization;
        if (req.url === "/v1/models") {
          res.writeHead(200, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ data: [{ id: "models/gemini-free" }, { id: "llama-free" }] }));
        }
        lastBody = JSON.parse(raw);
        if (lastBody.model === "silent-model") return; // молчит, как перегруженный бесплатный тариф
        if (lastBody.model === "busy-model") {
          res.writeHead(503, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "This model is currently experiencing high demand." } }));
        }
        if (mode === "rate_limit") {
          res.writeHead(429, { "Content-Type": "application/json" });
          return res.end(JSON.stringify({ error: { message: "Quota exceeded" } }));
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const chunk = (o: object) => res.write(`data: ${JSON.stringify(o)}\n\n`);
        chunk({ choices: [{ delta: { role: "assistant", content: "Откройте " } }] });
        chunk({ choices: [{ delta: { content: "«Открыть кассу»." }, finish_reason: mode === "length" ? "length" : "stop" }] });
        chunk({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 600 } } });
        res.end("data: [DONE]\n\n");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    process.env.ASSISTANT_API_KEY = "test-key";
    process.env.ASSISTANT_FIRST_BYTE_TIMEOUT_MS = "1000";
  });

  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const settings = () => ({ ...DEFAULT_SYSTEM_SETTINGS.assistant, provider: "custom" as const, model: "llama-free", baseUrl });
  const params = {
    model: "llama-free",
    max_tokens: 500,
    system: [
      { type: "text" as const, text: "БАЗА ЗНАНИЙ", cache_control: { type: "ephemeral" as const } },
      { type: "text" as const, text: "КОНТЕКСТ" },
    ],
    messages: [
      { role: "user" as const, content: "Как закрыть смену?" },
      { role: "assistant" as const, content: "Пока никак." },
      { role: "user" as const, content: "А продать?" },
    ],
  };

  it("переводит поток в события SDK и считает токены, в том числе из кэша", async () => {
    const llm = new AssistantLlm();
    const stream = llm.stream(settings(), params);
    let text = "";
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") text += e.delta.text;
    const final = await stream.finalMessage();
    expect(text).toBe("Откройте «Открыть кассу».");
    expect(final).toMatchObject({ stop_reason: "end_turn", usage: { input_tokens: 300, cache_read_input_tokens: 600, output_tokens: 12 } });
    expect(lastAuth).toBe("Bearer test-key");
    expect(lastBody).toMatchObject({ model: "llama-free", max_tokens: 500, stream: true });
    expect(lastBody.messages).toEqual([
      { role: "system", content: "БАЗА ЗНАНИЙ\n\nКОНТЕКСТ" },
      { role: "user", content: "Как закрыть смену?" },
      { role: "assistant", content: "Пока никак." },
      { role: "user", content: "А продать?" },
    ]);
  });

  it("при перегрузке основной модели (503) отвечает резервная", async () => {
    const stream = new AssistantLlm().stream({ ...settings(), model: "busy-model", fallbackModel: "llama-free" }, { ...params, model: "busy-model" });
    let text = "";
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") text += e.delta.text;
    expect(text).toBe("Откройте «Открыть кассу».");
    expect((await stream.finalMessage()).model).toBe("llama-free");
    expect(lastBody.model).toBe("llama-free");
  });

  it("если основная модель молчит, не ждёт полторы минуты, а переключается на резервную", async () => {
    const started = Date.now();
    const stream = new AssistantLlm().stream({ ...settings(), model: "silent-model", fallbackModel: "llama-free" }, { ...params, model: "silent-model" });
    for await (const _ of stream);
    expect((await stream.finalMessage()).model).toBe("llama-free");
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("без резервной модели 503 приходит как ошибка перегрузки", async () => {
    const stream = new AssistantLlm().stream({ ...settings(), model: "busy-model", fallbackModel: "" }, { ...params, model: "busy-model" });
    await expect((async () => {
      for await (const _ of stream);
    })()).rejects.toBeInstanceOf(Anthropic.InternalServerError);
  });

  it("сообщает об обрезанном ответе", async () => {
    mode = "length";
    const stream = new AssistantLlm().stream(settings(), params);
    for await (const _ of stream);
    expect((await stream.finalMessage()).stop_reason).toBe("max_tokens");
    mode = "ok";
  });

  it("превращает 429 в RateLimitError, как у Claude", async () => {
    mode = "rate_limit";
    const stream = new AssistantLlm().stream(settings(), params);
    await expect((async () => {
      for await (const _ of stream);
    })()).rejects.toBeInstanceOf(Anthropic.RateLimitError);
    await expect(stream.finalMessage()).rejects.toBeInstanceOf(Anthropic.RateLimitError);
    mode = "ok";
  });

  it("не может связаться — APIConnectionError", async () => {
    const stream = new AssistantLlm().stream({ ...settings(), baseUrl: "http://127.0.0.1:9/v1" }, params);
    await expect((async () => {
      for await (const _ of stream);
    })()).rejects.toBeInstanceOf(Anthropic.APIConnectionError);
  });

  it("загружает список моделей и проверяет наличие ключа", async () => {
    const llm = new AssistantLlm();
    expect(await llm.listModels(settings())).toEqual(["gemini-free", "llama-free"]);
    expect(llm.isConfigured({ provider: "ollama", baseUrl: "" })).toBe(true);
    delete process.env.GROQ_API_KEY;
    expect(llm.isConfigured({ provider: "groq", baseUrl: "" })).toBe(false);
  });
});
