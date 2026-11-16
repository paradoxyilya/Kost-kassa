import { Injectable, Logger } from "@nestjs/common";
import { createTransport, type Transporter } from "nodemailer";
import type { Locale } from "@kassa/shared";
import { env } from "../../config/env";
import { inviteMail, otpMail } from "./templates";

/**
 * Отправка писем через любой SMTP (SMTP_URL).
 * Без SMTP_URL письмо не уходит, а код пишется в лог — удобно при первом запуске.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger("Mail");
  private readonly transport: Transporter | null = env().SMTP_URL ? createTransport(env().SMTP_URL) : null;

  private async send(to: string, mail: { subject: string; text: string; html: string }): Promise<boolean> {
    if (!this.transport) return false;
    await this.transport.sendMail({ from: env().MAIL_FROM, to, ...mail });
    return true;
  }

  async sendOtp(to: string, code: string, locale: Locale): Promise<void> {
    const sent = await this.send(to, otpMail(code, locale, env().OTP_TTL_MIN));
    if (!sent) this.logger.warn(`SMTP не настроен. Код входа для ${to}: ${code}`);
  }

  async sendInvite(to: string, opts: { organization: string; inviter: string; role: string; locale: Locale }): Promise<void> {
    const loginUrl = `${env().WEB_URL}/login?email=${encodeURIComponent(to)}`;
    const sent = await this.send(to, inviteMail({ ...opts, loginUrl }));
    if (!sent) this.logger.warn(`SMTP не настроен. Приглашение для ${to}: ${loginUrl}`);
  }
}
