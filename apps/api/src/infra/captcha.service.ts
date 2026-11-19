import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { env, RECAPTCHA_TEST_SECRET } from "../config/env";
import { AppError } from "../common/errors";

/**
 * Проверка Google reCAPTCHA v2 («Я не робот») на сервере.
 * Токен одноразовый и живёт 2 минуты — его проверяет Google, подделать на клиенте нельзя.
 * Без токена или при ошибке связи с Google запрос отклоняется (fail closed).
 */
@Injectable()
export class CaptchaService {
  private readonly logger = new Logger("Captcha");

  get siteKey(): string {
    return env().RECAPTCHA_SITE_KEY;
  }

  get isTestKey(): boolean {
    return env().RECAPTCHA_SECRET_KEY === RECAPTCHA_TEST_SECRET;
  }

  /** Тестовые ключи Google существуют только для v2 — с ними версия всегда v2. */
  get version(): "v2" | "v3" {
    return this.isTestKey ? "v2" : env().RECAPTCHA_VERSION;
  }

  /**
   * action — для v3: какое действие подтверждает токен («login», «register»).
   * Токен, полученный для одной формы, не подойдёт для другой.
   */
  async verify(token: string | undefined, ip?: string, action?: string): Promise<void> {
    const fail = () => new AppError("captcha_failed", "Подтвердите, что вы не робот: отметьте галочку ещё раз.", HttpStatus.BAD_REQUEST, { fields: { captchaToken: "Подтвердите, что вы не робот" } });
    if (!token) throw fail();

    // В e2e-тестах Google недоступен: принимается только специальный токен и только при NODE_ENV=test.
    if (env().NODE_ENV === "test") {
      if (token !== "test-captcha-ok") throw fail();
      return;
    }

    const body = new URLSearchParams({ secret: env().RECAPTCHA_SECRET_KEY, response: token });
    if (ip) body.set("remoteip", ip);
    let result: { success?: boolean; score?: number; action?: string; "error-codes"?: string[] };
    try {
      const res = await fetch("https://www.google.com/recaptcha/api/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
      result = (await res.json()) as typeof result;
    } catch (e) {
      this.logger.warn(`Google reCAPTCHA недоступен: ${e instanceof Error ? e.message : e}`);
      throw new AppError("captcha_unavailable", "Не получилось проверить капчу. Обновите страницу и попробуйте ещё раз.", HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (!result.success) {
      this.logger.debug(`reCAPTCHA отклонила токен: ${(result["error-codes"] ?? []).join(", ")}`);
      throw fail();
    }
    if (this.version === "v3") {
      if (action && result.action !== action) {
        this.logger.warn(`reCAPTCHA v3: токен для «${result.action}», а ждали «${action}»`);
        throw fail();
      }
      if ((result.score ?? 0) < env().RECAPTCHA_MIN_SCORE) {
        this.logger.warn(`reCAPTCHA v3: низкая оценка ${result.score} (порог ${env().RECAPTCHA_MIN_SCORE}), ip ${ip ?? "?"}`);
        throw new AppError("captcha_low_score", "Не получилось подтвердить, что вы не робот. Обновите страницу и попробуйте ещё раз или войдите по паролю.", HttpStatus.BAD_REQUEST);
      }
    }
  }
}
