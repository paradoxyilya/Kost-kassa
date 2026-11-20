// очередь чеков пробитых без связи (офлайн продажи). id чека делается на телефоне,
// поэтому слать повторно не страшно: сервер вернёт уже пробитый, а не создаст второй.
// реальное время продажи уходит в clientCreatedAt (а время проведения на сервере = когда дошёл)
import { ApiError } from "./api-client";

export interface OutboxItem<B = unknown> {
  // id чека, такой же как в теле запроса
  id: string;
  body: B;
  // сумма к оплате в тиынах, для списка
  total: number;
  createdAt: string;
  attempts: number;
  // сервер отказал насовсем (например смену уже закрыли), сам больше не уйдёт
  failed: boolean;
  error: string | null;
}

export function enqueue<B>(list: OutboxItem<B>[], item: { id: string; body: B; total: number; createdAt?: string }): OutboxItem<B>[] {
  if (list.some((x) => x.id === item.id)) return list;
  return [...list, { id: item.id, body: item.body, total: item.total, createdAt: item.createdAt ?? new Date().toISOString(), attempts: 0, failed: false, error: null }];
}

// после такой ошибки пробуем позже: нет связи, таймаут, сервер упал
export function isTransient(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  return e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
}

// шлёт чеки по очереди как продавали. нет связи - стоп, остаток сохраняем.
// сервер отказал насовсем - помечаем чек и дальше (разберётся кассир)
export async function flush<B>(list: OutboxItem<B>[], send: (body: B) => Promise<unknown>): Promise<{ list: OutboxItem<B>[]; sent: number; offline: boolean }> {
  const rest: OutboxItem<B>[] = [];
  let sent = 0;
  let offline = false;
  for (const item of list) {
    if (offline || item.failed) {
      rest.push(item);
      continue;
    }
    try {
      await send(item.body);
      sent++;
    } catch (e) {
      if (isTransient(e)) {
        offline = true;
        rest.push({ ...item, attempts: item.attempts + 1, error: e instanceof Error ? e.message : null });
      } else {
        rest.push({ ...item, attempts: item.attempts + 1, failed: true, error: e instanceof Error ? e.message : String(e) });
      }
    }
  }
  return { list: rest, sent, offline };
}
