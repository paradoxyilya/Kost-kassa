import { Injectable, Logger } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import type { Locale } from "@kassa/shared";
import { env } from "../../config/env";
import { accountExistsMail, inviteMail, otpMail } from "./templates";
import { receiptHtml, receiptSubject, receiptText, type ReceiptData } from "@kassa/shared";
import { AppError } from "../../common/errors";

/**
 * Отправка писем через любой SMTP (SMTP_URL).
 * Без SMTP_URL письмо не уходит, а код пишется в лог — удобно при первом запуске.
 */
@Injectable()
export class MailService {
  async sendReceipt(to: string, receipt: ReceiptData, locale: Locale = "ru"): Promise<void> {
    try {
      const sent = await this.send(to, { subject: receiptSubject(receipt.number, locale), text: receiptText(receipt, locale), html: receiptHtml(receipt, 80, undefined, locale) });
      if (!sent) throw new Error("unconfigured");
    } catch {
      throw new AppError("receipt_mail_failed", "Не удалось отправить чек. Проверьте настройки почты и повторите.", 503);
    }
  }
  private readonly logger = new Logger("Mail");
  private readonly transport: Transporter | null = env().SMTP_URL ? createTransport(env().SMTP_URL) : null;

  /** Последние письма для тестового ящика. Заполняется только при DEV_MAILBOX=true вне production. */
  readonly devMailbox: { id: number; to: string; subject: string; html: string; at: string }[] = [];
  readonly devMailboxEnabled = env().DEV_MAILBOX === "true" && env().NODE_ENV !== "production";

  private async send(to: string, mail: { subject: string; text: string; html: string }): Promise<boolean> {
    if (this.devMailboxEnabled) {
      this.devMailbox.unshift({ id: Date.now(), to, subject: mail.subject, html: mail.html, at: new Date().toISOString() });
      this.devMailbox.length = Math.min(this.devMailbox.length, 30);
      if (!this.transport) return true;
    }
    if (!this.transport) return false;
    await this.transport.sendMail({ from: env().MAIL_FROM, to, ...mail });
    return true;
  }

  async sendOtp(to: string, code: string, locale: Locale, purpose: "login" | "register" | "reset" = "login"): Promise<void> {
    const sent = await this.send(to, otpMail(code, locale, env().OTP_TTL_MIN, purpose));
    if (!sent) this.logger.warn(`SMTP не настроен. Код ${purpose === "register" ? "регистрации" : purpose === "reset" ? "смены пароля" : "входа"} для ${to}: ${code}`);
  }

  /** Проверка настроек почты из админ-панели. Отправляет только через настоящий SMTP. */
  async sendTest(to: string): Promise<void> {
    if (!this.transport) throw new Error("SMTP не настроен");
    await this.transport.sendMail({
      from: env().MAIL_FROM,
      to,
      subject: "Kassa: проверка почты",
      text: `Это тестовое письмо из админ-панели Kassa. Если вы его получили, отправка почты работает.\n\n${new Date().toLocaleString("ru-RU")}`,
    });
  }

  async sendAccountExists(to: string, locale: Locale): Promise<void> {
    const loginUrl = `${env().WEB_URL}/login?email=${encodeURIComponent(to)}`;
    const sent = await this.send(to, accountExistsMail(loginUrl, locale));
    if (!sent) this.logger.warn(`SMTP не настроен. ${to} уже зарегистрирован — письмо «войдите» не отправлено.`);
  }

  async sendInvite(to: string, opts: { organization: string; inviter: string; role: string; locale: Locale }): Promise<void> {
    const loginUrl = `${env().WEB_URL}/login?email=${encodeURIComponent(to)}`;
    const sent = await this.send(to, inviteMail({ ...opts, loginUrl }));
    if (!sent) this.logger.warn(`SMTP не настроен. Приглашение для ${to}: ${loginUrl}`);
  }
}
