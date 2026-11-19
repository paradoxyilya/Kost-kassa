/** Тот же код повторно засчитывается не раньше чем через это время: камера видит штрихкод много раз в секунду. */
export const SAME_CODE_COOLDOWN_MS = 1500;

/** Нужно ли принять скан: новый код — сразу, тот же — после паузы. */
export function acceptScan(last: { code: string; at: number } | null, code: string, now: number) {
  return !last || last.code !== code || now - last.at >= SAME_CODE_COOLDOWN_MS;
}
