import { ApiError } from "./api-client";
import { enqueue, flush, type OutboxItem } from "./outbox";

const add = (list: OutboxItem<{ n: number }>[], n: number) => enqueue(list, { id: `s${n}`, body: { n }, total: n * 100, createdAt: `2026-11-19T10:0${n}:00.000Z` });

describe("очередь офлайн-чеков", () => {
  it("не дублирует чек с тем же id", () => {
    const list = add(add([], 1), 1);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "s1", attempts: 0, failed: false, error: null });
  });

  it("отправляет по порядку и останавливается, когда пропала связь", async () => {
    const list = add(add(add([], 1), 2), 3);
    const sent: number[] = [];
    const r = await flush(list, async (b) => {
      if (b.n === 2) throw new ApiError(0, "network", "Нет связи");
      sent.push(b.n);
    });
    expect(sent).toEqual([1]);
    expect(r).toMatchObject({ sent: 1, offline: true });
    expect(r.list.map((x) => [x.id, x.attempts])).toEqual([["s2", 1], ["s3", 0]]);
    // Связь вернулась — уходит остаток, в том же порядке.
    const again = await flush(r.list, async (b) => void sent.push(b.n));
    expect(sent).toEqual([1, 2, 3]);
    expect(again).toMatchObject({ sent: 2, offline: false, list: [] });
  });

  it("окончательный отказ сервера помечает чек и не блокирует остальные", async () => {
    const list = add(add([], 1), 2);
    const r = await flush(list, async (b) => {
      if (b.n === 1) throw new ApiError(409, "shift_closed", "Смена закрыта");
    });
    expect(r.sent).toBe(1);
    expect(r.list).toEqual([expect.objectContaining({ id: "s1", failed: true, error: "Смена закрыта" })]);
    // Помеченный чек сам больше не отправляется.
    const send = jest.fn();
    await flush(r.list, send);
    expect(send).not.toHaveBeenCalled();
  });

  it("сбой сервера (5xx) — повторить позже", async () => {
    const r = await flush(add([], 1), async () => {
      throw new ApiError(503, "unavailable", "Сервер недоступен");
    });
    expect(r).toMatchObject({ offline: true, list: [expect.objectContaining({ failed: false, attempts: 1 })] });
  });
});
