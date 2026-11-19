/**
 * Очередь чеков, пробитых без связи (офлайн-продажи). Чек получает id на телефоне, поэтому
 * повторная отправка безопасна: сервер вернёт уже пробитый чек, а не создаст второй.
 * Фактическое время продажи передаётся в clientCreatedAt и сохраняется в чеке на сервере
 * (время проведения чека на сервере — момент, когда он дошёл).
 */
import { ApiError } from "./api-client";

export interface OutboxItem<B = unknown> {
  /** id чека — тот же, что в теле запроса. */
  id: string;
  body: B;
  /** Сумма к оплате, тиын — для списка и уведомления. */
  total: number;
  createdAt: string;
  attempts: number;
  /** Сервер окончательно отказал (например, смена уже закрыта): чек не будет отправляться сам. */
  failed: boolean;
  error: string | null;
}

export function enqueue<B>(list: OutboxItem<B>[], item: { id: string; body: B; total: number; createdAt?: string }): OutboxItem<B>[] {
  if (list.some((x) => x.id === item.id)) return list;
  return [...list, { id: item.id, body: item.body, total: item.total, createdAt: item.createdAt ?? new Date().toISOString(), attempts: 0, failed: false, error: null }];
}

/** Ошибка, после которой стоит повторить позже: нет связи, тайм-аут, сбой сервера. */
export function isTransient(e: unknown): boolean {
  if (!(e instanceof ApiError)) return true;
  return e.status === 0 || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500;
}

/**
 * Отправляет чеки по очереди, в порядке продажи. Нет связи — останавливается и сохраняет
 * остаток; сервер отказал окончательно — помечает чек и идёт дальше (его разберёт кассир).
 */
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
