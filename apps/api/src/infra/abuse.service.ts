import { HttpStatus, Injectable } from "@nestjs/common";
import { env } from "../config/env";
import { AppError } from "../common/errors";

interface Window {
  count: number;
  resetAt: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LOGIN_FAILS = 8; // неверных паролей подряд до блокировки
const LOGIN_LOCK_MS = 15 * 60_000;

/**
 * Защита от спама и подбора, дополняет лимиты по IP из ThrottlerGuard:
 *  • писем в сутки на весь сервер — чтобы ботнет не сжёг квоту Gmail и не увёл ящик в спам;
 *  • писем в час с одного IP — чтобы нельзя было бомбить чужие адреса кодами;
 *  • блокировка входа по паролю для адреса после серии ошибок — от распределённого перебора.
 * Счётчики в памяти процесса: при нескольких экземплярах API их нужно вынести в Redis.
 */
@Injectable()
export class AbuseService {
  private readonly mailPerIp = new Map<string, Window>();
  private mailTotal: Window = { count: 0, resetAt: Date.now() + DAY };
  private readonly loginFails = new Map<string, { fails: number; lockedUntil: number }>();

  private hit(map: Map<string, Window>, key: string, ttl: number): number {
    const now = Date.now();
    const w = map.get(key);
    if (!w || w.resetAt <= now) {
      map.set(key, { count: 1, resetAt: now + ttl });
      if (map.size > 50_000) this.sweep(map);
      return 1;
    }
    w.count += 1;
    return w.count;
  }

  private sweep(map: Map<string, { resetAt?: number; lockedUntil?: number }>) {
    const now = Date.now();
    for (const [k, v] of map) if ((v.resetAt ?? v.lockedUntil ?? 0) <= now) map.delete(k);
  }

  /** Вызывается перед каждой отправкой письма с кодом. */
  assertCanSendMail(ip: string | undefined) {
    const now = Date.now();
    if (this.mailTotal.resetAt <= now) this.mailTotal = { count: 0, resetAt: now + DAY };
    if (this.mailTotal.count >= env().MAIL_DAILY_LIMIT) {
      throw new AppError("mail_quota", "Сервис временно не отправляет письма. Попробуйте позже или войдите по паролю.", HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (this.hit(this.mailPerIp, ip ?? "unknown", HOUR) > env().MAIL_PER_IP_HOURLY) {
      throw new AppError("ip_mail_limit", "С вашего адреса отправлено слишком много писем. Попробуйте через час.", HttpStatus.TOO_MANY_REQUESTS);
    }
    this.mailTotal.count += 1;
  }

  /** Перед проверкой пароля. Одинаково для существующих и несуществующих адресов — не выдаёт, есть ли аккаунт. */
  assertLoginAllowed(email: string) {
    const s = this.loginFails.get(email);
    if (s && s.lockedUntil > Date.now()) {
      const min = Math.ceil((s.lockedUntil - Date.now()) / 60_000);
      throw new AppError("login_locked", `Слишком много неверных попыток. Попробуйте через ${min} мин. или войдите по коду из письма.`, HttpStatus.TOO_MANY_REQUESTS, { retryInMin: min });
    }
  }

  loginFailed(email: string) {
    const s = this.loginFails.get(email) ?? { fails: 0, lockedUntil: 0 };
    s.fails += 1;
    if (s.fails >= LOGIN_FAILS) {
      s.fails = 0;
      s.lockedUntil = Date.now() + LOGIN_LOCK_MS;
    }
    this.loginFails.set(email, s);
    if (this.loginFails.size > 50_000) this.sweep(this.loginFails);
  }

  loginSucceeded(email: string) {
    this.loginFails.delete(email);
  }
}
