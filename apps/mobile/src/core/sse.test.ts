import { assistantReply, parseSse, plainMarkdown } from "./sse";

describe("SSE ответа помощника", () => {
  it("собирает id диалога, текст и ошибку из потока", () => {
    const stream =
      'event: meta\ndata: {"conversationId":"c1","title":"Смена"}\n\n' +
      'event: delta\ndata: {"text":"Откройте "}\n\n' +
      'event: delta\ndata: {"text":"«Касса»."}\n\n' +
      'event: done\ndata: {"messageId":"m1"}\n\n';
    expect(assistantReply(parseSse(stream))).toEqual({ conversationId: "c1", text: "Откройте «Касса».", error: null });
    const failed = 'event: meta\ndata: {"conversationId":"c2"}\n\nevent: error\ndata: {"message":"Перегрузка"}\n\nevent: delta\ndata: {"tex';
    expect(assistantReply(parseSse(failed))).toEqual({ conversationId: "c2", text: "", error: "Перегрузка" });
  });

  it("показывает Markdown простым текстом", () => {
    expect(plainMarkdown("## Шаги\n- Нажмите **«Закрыть смену»**\n- Код `Z`")).toBe("Шаги\n• Нажмите «Закрыть смену»\n• Код Z");
  });
});
