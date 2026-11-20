import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SYSTEM_SETTINGS } from "@kassa/shared";
import { AssistantLlm } from "../src/modules/assistant/assistant-llm";
import { KASSA_KNOWLEDGE } from "../src/modules/assistant/knowledge";

// живая проверка помощника на настоящем Gemini (нужен GEMINI_API_KEY в apps/api/.env и интернет).
// в обычный прогон не входит, запускать так:
//   pnpm --filter @kassa/api exec jest --testRegex "live-spec" test/assistant.live-spec.ts
describe("Помощник на Gemini (живой запрос)", () => {
  beforeAll(() => {
    const line = readFileSync(join(__dirname, "..", ".env"), "utf8").match(/^GEMINI_API_KEY="?([^"\r\n]+)"?/m);
    if (line) process.env.GEMINI_API_KEY = line[1];
  });

  it("отвечает на «как закрыть смену» по базе знаний Kassa", async () => {
    const llm = new AssistantLlm();
    const s = DEFAULT_SYSTEM_SETTINGS.assistant;
    expect(llm.isConfigured(s)).toBe(true);
    const stream = llm.stream(s, {
      model: s.model,
      max_tokens: s.maxTokens,
      system: [{ type: "text", text: KASSA_KNOWLEDGE }, { type: "text", text: "<user_context>Роль: Кассир. Сейчас открыт раздел: «Касса».</user_context>" }],
      messages: [{ role: "user", content: "Как закрыть смену?" }],
    });
    let text = "";
    let parts = 0;
    for await (const e of stream) if (e.type === "content_block_delta" && e.delta.type === "text_delta") (text += e.delta.text), parts++;
    const final = await stream.finalMessage();
    console.log(`модель: ${final.model}, частей потока: ${parts}, токены: ${JSON.stringify(final.usage)}\n\n${text}`);
    expect(text.length).toBeGreaterThan(20);
  }, 120_000);
});
