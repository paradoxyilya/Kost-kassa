import { HttpStatus, Injectable } from "@nestjs/common";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import type { Locale } from "@kassa/shared";
import { env } from "../../config/env";
import type { AuthContext } from "../../common/auth-context";
import { AppError, unauthorized } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { CryptoService } from "../../infra/crypto.service";
import { MailService } from "../../infra/mail/mail.service";
import { PrismaService } from "../../infra/prisma.service";
import { RequestMeta, TokenPair, TokensService } from "./tokens.service";

const RESEND_AFTER_SEC = 60;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

authenticator.options = { window: 1 };

export type LoginResult = ({ twoFactorRequired: false } & TokenPair & { me: Awaited<ReturnType<AuthService["me"]>> }) | { twoFactorRequired: true; challengeToken: string };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly mail: MailService,
    private readonly tokens: TokensService,
    private readonly plans: PlanLimitsService,
  ) {}

  private codeHash(email: string, code: string) {
    return this.crypto.hmac(`otp:${email}:${code}`);
  }

  /** Отправляет код входа. Для нового и существующего адреса ответ одинаков. */
  async requestCode(email: string, locale?: Locale): Promise<{ resendInSec: number; expiresInMin: number }> {
    const since = new Date(Date.now() - 3_600_000);
    const recent = await this.prisma.otpCode.findMany({ where: { destination: email, purpose: "LOGIN", createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const last = recent[0];
    if (last) {
      const wait = RESEND_AFTER_SEC - Math.floor((Date.now() - last.createdAt.getTime()) / 1000);
      if (wait > 0) throw new AppError("code_too_soon", `Код уже отправлен. Новый можно запросить через ${wait} сек.`, HttpStatus.TOO_MANY_REQUESTS, { resendInSec: wait });
    }
    if (recent.length >= MAX_CODES_PER_HOUR) {
      throw new AppError("code_limit", "Слишком много запросов кода на этот адрес. Попробуйте через час.", HttpStatus.TOO_MANY_REQUESTS);
    }

    const user = await this.prisma.user.findUnique({ where: { email }, select: { locale: true } });
    const code = this.crypto.otp();
    await this.prisma.otpCode.create({
      data: { channel: "EMAIL", destination: email, purpose: "LOGIN", codeHash: this.codeHash(email, code), expiresAt: new Date(Date.now() + env().OTP_TTL_MIN * 60_000) },
    });
    try {
      await this.mail.sendOtp(email, code, user?.locale ?? locale ?? "ru");
    } catch {
      throw new AppError("mail_failed", "Не получилось отправить письмо. Проверьте адрес и попробуйте ещё раз.", HttpStatus.BAD_GATEWAY);
    }
    return { resendInSec: RESEND_AFTER_SEC, expiresInMin: env().OTP_TTL_MIN };
  }

  async verifyCode(email: string, code: string, meta: RequestMeta): Promise<LoginResult> {
    const otp = await this.prisma.otpCode.findFirst({ where: { destination: email, purpose: "LOGIN", consumedAt: null }, orderBy: { createdAt: "desc" } });
    if (!otp || otp.expiresAt < new Date()) throw new AppError("code_expired", "Код устарел. Запросите новый.");
    if (otp.attempts >= MAX_ATTEMPTS) throw new AppError("code_exhausted", "Слишком много неверных попыток. Запросите новый код.");
    if (!this.crypto.safeEqual(otp.codeHash, this.codeHash(email, code))) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      const left = MAX_ATTEMPTS - otp.attempts - 1;
      throw new AppError("code_invalid", left > 0 ? `Код не подошёл. Осталось попыток: ${left}.` : "Код не подошёл. Запросите новый.", HttpStatus.BAD_REQUEST, { attemptsLeft: left });
    }
    await this.prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });

    const user = await this.prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, fullName: "" },
    });
    if (user.deletedAt) throw new AppError("user_deleted", "Этот аккаунт удалён. Напишите в поддержку, чтобы восстановить его.", 403);
    return this.afterFirstFactor(user, meta);
  }

  async passwordLogin(email: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    const ok = !!user?.passwordHash && !user.deletedAt && (await argon2.verify(user.passwordHash, password));
    if (!user || !ok) throw new AppError("credentials_invalid", "Почта или пароль не подходят.", 401);
    return this.afterFirstFactor(user, meta);
  }

  private async afterFirstFactor(user: { id: string; totpEnabledAt: Date | null }, meta: RequestMeta): Promise<LoginResult> {
    if (user.totpEnabledAt) return { twoFactorRequired: true, challengeToken: await this.tokens.twoFactorChallenge(user.id) };
    return this.completeLogin(user.id, meta);
  }

  async twoFactorLogin(challengeToken: string, code: string, meta: RequestMeta): Promise<LoginResult> {
    const userId = await this.tokens.verifyTwoFactorChallenge(challengeToken);
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user?.totpSecret || !user.totpEnabledAt) throw unauthorized();
    if (!authenticator.check(code, this.crypto.decrypt(user.totpSecret))) throw new AppError("totp_invalid", "Код из приложения не подошёл. Проверьте время на телефоне и попробуйте ещё раз.");
    return this.completeLogin(userId, meta);
  }

  private async completeLogin(userId: string, meta: RequestMeta): Promise<LoginResult> {
    // Первый вход приглашённого сотрудника подтверждает приглашение.
    await this.prisma.membership.updateMany({ where: { userId, status: "INVITED", deletedAt: null }, data: { status: "ACTIVE", hiredAt: new Date() } });
    await this.prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    const membership = await this.prisma.membership.findFirst({
      where: { userId, status: "ACTIVE", deletedAt: null, organization: { deletedAt: null } },
      orderBy: [{ isOwner: "desc" }, { createdAt: "asc" }],
      select: { organizationId: true },
    });
    const organizationId = membership?.organizationId ?? null;
    const pair = await this.tokens.issue(userId, organizationId, meta);
    return { twoFactorRequired: false, ...pair, me: await this.me(userId, organizationId) };
  }

  async refresh(refreshToken: string, meta: RequestMeta) {
    const { userId, ...pair } = await this.tokens.rotate(refreshToken, meta);
    return pair;
  }

  async switchOrganization(auth: AuthContext, organizationId: string) {
    const membership = await this.prisma.membership.findFirst({ where: { userId: auth.userId, organizationId, status: "ACTIVE", deletedAt: null, organization: { deletedAt: null } } });
    if (!membership) throw new AppError("not_found", "Компания не найдена или у вас нет к ней доступа", 404);
    const accessToken = await this.tokens.switchOrganization(auth.sessionId, auth.userId, organizationId);
    return { accessToken, expiresIn: env().ACCESS_TTL_SEC, me: await this.me(auth.userId, organizationId) };
  }

  /** Всё, что нужно клиенту после входа: пользователь, текущая компания, права, тариф. */
  async me(userId: string, organizationId: string | null) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, email: true, phone: true, fullName: true, locale: true, totpEnabledAt: true, passwordHash: true },
    });
    const memberships = await this.prisma.membership.findMany({
      where: { userId, status: "ACTIVE", deletedAt: null, organization: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, isOwner: true, position: true, allBranches: true, organization: { select: { id: true, name: true } }, role: { select: { id: true, name: true, permissions: true } }, branches: { select: { branchId: true } } },
    });
    const current = memberships.find((m) => m.organization.id === organizationId) ?? null;
    const subscription = current ? await this.plans.effective(current.organization.id) : null;
    return {
      user: { id: user.id, email: user.email, phone: user.phone, fullName: user.fullName, locale: user.locale, twoFactorEnabled: !!user.totpEnabledAt, hasPassword: !!user.passwordHash },
      organizations: memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, role: m.role.name, isOwner: m.isOwner })),
      organization: current && { id: current.organization.id, name: current.organization.name },
      membership: current && {
        id: current.id,
        isOwner: current.isOwner,
        position: current.position,
        role: { id: current.role.id, name: current.role.name },
        permissions: current.role.permissions,
        allBranches: current.isOwner || current.allBranches,
        branchIds: current.branches.map((b) => b.branchId),
      },
      subscription: subscription && { plan: subscription.plan.code, planName: subscription.plan.name, status: subscription.status, trialDaysLeft: subscription.trialDaysLeft, features: subscription.plan.features },
      needsOnboarding: memberships.length === 0,
    };
  }

  // ── Двухфакторная защита (TOTP) ──

  async twoFactorSetup(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.totpEnabledAt) throw new AppError("totp_already_enabled", "Двухфакторная защита уже включена.");
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: userId }, data: { totpSecret: this.crypto.encrypt(secret) } });
    return { secret, otpauthUrl: authenticator.keyuri(user.email, "Kassa", secret) };
  }

  async twoFactorEnable(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpSecret) throw new AppError("totp_not_started", "Сначала отсканируйте QR-код в приложении-аутентификаторе.");
    if (!authenticator.check(code, this.crypto.decrypt(user.totpSecret))) throw new AppError("totp_invalid", "Код из приложения не подошёл. Проверьте время на телефоне и попробуйте ещё раз.");
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: new Date() } });
    return { twoFactorEnabled: true };
  }

  async twoFactorDisable(userId: string, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.totpSecret || !user.totpEnabledAt) return { twoFactorEnabled: false };
    if (!authenticator.check(code, this.crypto.decrypt(user.totpSecret))) throw new AppError("totp_invalid", "Код из приложения не подошёл.");
    await this.prisma.user.update({ where: { id: userId }, data: { totpEnabledAt: null, totpSecret: null } });
    return { twoFactorEnabled: false };
  }

  async setPassword(auth: AuthContext, password: string) {
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
    await this.prisma.user.update({ where: { id: auth.userId }, data: { passwordHash } });
    return { hasPassword: true };
  }

  logout(auth: AuthContext) {
    return this.tokens.revoke(auth.sessionId);
  }
}
