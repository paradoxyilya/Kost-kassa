import { HttpStatus, Injectable } from "@nestjs/common";
import { env } from "../config/env";
import { AppError } from "../common/errors";

interface Window {
  count: number;
  resetAt: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const LOGIN_FAILS = 8; // столько неверных паролей подряд и блок
const LOGIN_LOCK_MS = 15 * 60_000;
// потолок попыток входа на один адрес за 15 минут. он не зависит от IP,
// поэтому подставной X-Forwarded-For его не расширяет - только замедляет
const LOGIN_ATTEMPTS = 30;
const LOGIN_WINDOW_MS = 15 * 60_000;

// защита от спама и перебора (кроме лимитов по IP в ThrottlerGuard):
//  - писем в сутки на весь сервер, а то боты сожгут квоту gmail и ящик уйдёт в спам
//  - писем в час с одного IP, чтобы чужие ящики кодами не заваливали
//  - потолок писем на ОДИН адрес - этот не обходится подменой IP
//  - блок входа по паролю на адрес после кучи ошибок
//  - потолок попыток входа на адрес - тоже не зависит от IP, ловит распыл по чужим аккаунтам
// счётчики пока в памяти. если поднимать несколько api - надо переносить в redis
@Injectable()
export class AbuseService {
  private readonly mailPerIp = new Map<string, Window>();
  private mailTotal: Window = { count: 0, resetAt: Date.now() + DAY };
  private readonly loginFails = new Map<string, { fails: number; lockedUntil: number }>();
  private readonly loginAttempts = new Map<string, Window>();
  private readonly mailPerEmail = new Map<string, Window>();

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

  // перед каждой отправкой кода
  assertCanSendMail(ip: string | undefined, email?: string) {
    const now = Date.now();
    if (this.mailTotal.resetAt <= now) this.mailTotal = { count: 0, resetAt: now + DAY };
    if (this.mailTotal.count >= env().MAIL_DAILY_LIMIT) {
      throw new AppError("mail_quota", "Сервис временно не отправляет письма. Попробуйте позже или войдите по паролю.", HttpStatus.SERVICE_UNAVAILABLE);
    }
    // потолок на адрес не зависит от IP: подставной X-Forwarded-For его не расширяет
    if (email && this.hit(this.mailPerEmail, email, HOUR) > env().MAIL_PER_EMAIL_HOURLY) {
      throw new AppError("email_mail_limit", "На этот адрес слишком часто отправляем письма. Попробуйте через час.", HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.hit(this.mailPerIp, ip ?? "unknown", HOUR) > env().MAIL_PER_IP_HOURLY) {
      throw new AppError("ip_mail_limit", "С вашего адреса отправлено слишком много писем. Попробуйте через час.", HttpStatus.TOO_MANY_REQUESTS);
    }
    this.mailTotal.count += 1;
  }

  // перед проверкой пароля. для любых адресов одинаково, чтобы не палить есть аккаунт или нет
  assertLoginAllowed(email: string) {
    const s = this.loginFails.get(email);
    if (s && s.lockedUntil > Date.now()) {
      const min = Math.ceil((s.lockedUntil - Date.now()) / 60_000);
      throw new AppError("login_locked", `Слишком много неверных попыток. Попробуйте через ${min} мин. или войдите по коду из письма.`, HttpStatus.TOO_MANY_REQUESTS, { retryInMin: min });
    }
  }

  // сколько раз по этой почте вообще стучались за окно. ловит перебор по чужим аккаунтам,
  // когда атакующий раскидывает попытки по разным адресам и меняет IP на каждом
  assertLoginRate(email: string, ip: string | undefined) {
    const n = this.hit(this.loginAttempts, email, LOGIN_WINDOW_MS);
    if (n > LOGIN_ATTEMPTS) {
      throw new AppError("login_rate", `Слишком много попыток входа. Подождите 15 минут или запросите код на почту. IP: ${ip ?? "?"}`, HttpStatus.TOO_MANY_REQUESTS);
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
