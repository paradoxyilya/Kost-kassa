import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { Prisma, type OtpPurpose } from "@prisma/client";
import * as argon2 from "argon2";
import { authenticator } from "otplib";
import type { Locale, RegisterInput, UpdateProfileInput } from "@kassa/shared";
import { env } from "../../config/env";
import type { AuthContext } from "../../common/auth-context";
import { AppError, unauthorized } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AbuseService } from "../../infra/abuse.service";
import { CaptchaService } from "../../infra/captcha.service";
import { CryptoService } from "../../infra/crypto.service";
import { MailService } from "../../infra/mail/mail.service";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";
import { OrganizationDetails, OrganizationsService } from "../organizations/organizations.service";
import { RequestMeta, TokenPair, TokensService } from "./tokens.service";

/** Хэш одноразового кода из письма: HMAC с секретом приложения, код в базе открытым не хранится. */
export const otpCodeHash = (crypto: CryptoService, email: string, code: string) => crypto.hmac(`otp:${email}:${code}`);

interface PendingRegistration {
  fullName: string;
  phone: string;
  passwordHash: string;
  locale: Locale;
  org: OrganizationDetails;
}

const RESEND_AFTER_SEC = 60;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

authenticator.options = { window: 1 };

export type LoginResult = ({ twoFactorRequired: false } & TokenPair & { me: Awaited<ReturnType<AuthService["me"]>> }) | { twoFactorRequired: true; challengeToken: string };

@Injectable()
export class AuthService {
  private readonly logger = new Logger("Auth");

  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly mail: MailService,
    private readonly tokens: TokensService,
    private readonly plans: PlanLimitsService,
    private readonly captcha: CaptchaService,
    private readonly abuse: AbuseService,
    private readonly organizations: OrganizationsService,
    private readonly settings: SettingsService,
  ) {}

  private codeHash(email: string, code: string) {
    return otpCodeHash(this.crypto, email, code);
  }

  /** Лимиты на один адрес: не чаще раза в минуту и не больше пяти кодов в час. */
  private async assertCodeRate(email: string, purpose: OtpPurpose) {
    const since = new Date(Date.now() - 3_600_000);
    const recent = await this.prisma.otpCode.findMany({ where: { destination: email, purpose, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const last = recent[0];
    if (last) {
      const wait = RESEND_AFTER_SEC - Math.floor((Date.now() - last.createdAt.getTime()) / 1000);
      if (wait > 0) throw new AppError("code_too_soon", `Код уже отправлен. Новый можно запросить через ${wait} сек.`, HttpStatus.TOO_MANY_REQUESTS, { resendInSec: wait });
    }
    if (recent.length >= MAX_CODES_PER_HOUR) {
      throw new AppError("code_limit", "Слишком много запросов кода на этот адрес. Попробуйте через час.", HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private async deliver(send: () => Promise<void>) {
    try {
      await send();
    } catch {
      throw new AppError("mail_failed", "Не получилось отправить письмо. Проверьте адрес и попробуйте ещё раз.", HttpStatus.BAD_GATEWAY);
    }
  }

  /** Отправляет код входа. Для нового и существующего адреса ответ одинаков. Нужна капча: письма — главный канал для спама. */
  async requestCode(email: string, locale: Locale | undefined, captchaToken: string | undefined, meta: RequestMeta): Promise<{ resendInSec: number; expiresInMin: number }> {
    await this.captcha.verify(captchaToken, meta.ip, "login");
    await this.assertCodeRate(email, "LOGIN");
    this.abuse.assertCanSendMail(meta.ip);

    const user = await this.prisma.user.findUnique({ where: { email }, select: { locale: true } });
    const code = this.crypto.otp();
    await this.prisma.otpCode.create({
      data: { channel: "EMAIL", destination: email, purpose: "LOGIN", codeHash: this.codeHash(email, code), expiresAt: new Date(Date.now() + env().OTP_TTL_MIN * 60_000) },
    });
    await this.deliver(() => this.mail.sendOtp(email, code, user?.locale ?? locale ?? "ru"));
    return { resendInSec: RESEND_AFTER_SEC, expiresInMin: env().OTP_TTL_MIN };
  }

  /** Находит последний неиспользованный код, считает попытки и гасит его. Общая часть входа и регистрации. */
  private async consumeCode(email: string, code: string, purpose: OtpPurpose, beforeConsume?: () => Promise<void>) {
    const otp = await this.prisma.otpCode.findFirst({ where: { destination: email, purpose, consumedAt: null }, orderBy: { createdAt: "desc" } });
    if (!otp || otp.expiresAt < new Date()) throw new AppError("code_expired", "Код устарел. Запросите новый.");
    if (otp.attempts >= MAX_ATTEMPTS) throw new AppError("code_exhausted", "Слишком много неверных попыток. Запросите новый код.");
    if (!this.crypto.safeEqual(otp.codeHash, this.codeHash(email, code))) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      const left = MAX_ATTEMPTS - otp.attempts - 1;
      throw new AppError("code_invalid", left > 0 ? `Код не подошёл. Осталось попыток: ${left}.` : "Код не подошёл. Запросите новый.", HttpStatus.BAD_REQUEST, { attemptsLeft: left });
    }
    // Код верный; проверка может остановить вход, не сжигая код (например, чтобы переспросить человека).
    await beforeConsume?.();
    // Гасим условно: при двух одновременных запросах с верным кодом пройдёт только один.
    const { count } = await this.prisma.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: new Date() } });
    if (count === 0) throw new AppError("code_expired", "Код уже использован. Запросите новый.");
    return otp;
  }

  /**
   * Вход по коду. На незнакомый адрес аккаунт создаётся только с createAccount: true — иначе опечатка в почте
   * молча заводила новый пустой аккаунт. Ответ «аккаунта нет» отдаётся лишь после верного кода, то есть только
   * владельцу ящика, — по нему нельзя перебором узнать, кто зарегистрирован. Код при этом не гасится.
   */
  async verifyCode(email: string, code: string, meta: RequestMeta, createAccount = false): Promise<LoginResult> {
    await this.consumeCode(email, code, "LOGIN", async () => {
      if (createAccount) return;
      const exists = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
      if (!exists) throw new AppError("account_not_found", `Аккаунта с адресом ${email} нет. Проверьте адрес или создайте новый аккаунт.`, HttpStatus.NOT_FOUND);
    });
    const user = await this.prisma.user.upsert({
      where: { email },
      update: { emailVerifiedAt: new Date() },
      create: { email, fullName: "", emailVerifiedAt: new Date() },
    });
    if (user.deletedAt) throw new AppError("user_deleted", "Этот аккаунт удалён. Напишите в поддержку, чтобы восстановить его.", 403);
    return this.afterFirstFactor(user, meta);
  }

  // ── Регистрация компании с паролем ──

  /**
   * Шаг 1: проверяет капчу и данные, отправляет код на почту. Пользователь и компания ещё не создаются —
   * данные формы (с уже захэшированным паролем) лежат зашифрованными рядом с кодом до подтверждения.
   * Ответ одинаков для свободного и занятого адреса: на занятый уходит письмо «вы уже зарегистрированы».
   */
  async register(input: RegisterInput, meta: RequestMeta): Promise<{ resendInSec: number; expiresInMin: number }> {
    const ok = { resendInSec: RESEND_AFTER_SEC, expiresInMin: env().OTP_TTL_MIN };
    await this.captcha.verify(input.captchaToken, meta.ip, "register");
    // Скрытое поле заполняют только боты: делаем вид, что всё прошло, но ничего не отправляем.
    if (input.website) return ok;
    if (!(await this.settings.get()).registrationOpen) {
      throw new AppError("registration_closed", "Регистрация новых компаний временно закрыта. Попробуйте позже.", HttpStatus.SERVICE_UNAVAILABLE);
    }
    await this.assertCodeRate(input.email, "REGISTER");
    this.abuse.assertCanSendMail(meta.ip);

    const locale = input.locale ?? "ru";
    const expiresAt = new Date(Date.now() + env().OTP_TTL_MIN * 60_000);
    const existing = await this.prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) {
      // Строка кода нужна только для лимитов; подобрать её нельзя — хэш от случайного значения.
      await this.prisma.otpCode.create({ data: { destination: input.email, purpose: "REGISTER", codeHash: this.crypto.hmac(this.crypto.randomToken()), expiresAt, consumedAt: new Date() } });
      await this.deliver(() => this.mail.sendAccountExists(input.email, locale));
      return ok;
    }

    const pending: PendingRegistration = {
      fullName: input.fullName,
      phone: input.phone,
      passwordHash: await this.hashPassword(input.password),
      locale,
      org: {
        name: input.companyName,
        legalName: input.companyName,
        legalForm: /^\s*ИП\b/i.test(input.companyName) ? "IP" : /^\s*ТОО\b/i.test(input.companyName) ? "TOO" : input.bin[4] === "4" || input.bin[4] === "5" ? "TOO" : "IP",
        bin: input.bin,
        address: input.address,
        phone: input.phone,
        email: input.email,
        taxRegime: input.taxRegime,
        okedCode: input.oked || null,
        isVatPayer: !!(input.vatSeries && input.vatNumber),
        vatSeries: input.vatSeries || null,
        vatNumber: input.vatNumber || null,
        vatRateBp: input.vatRateBp ?? 1600,
        defaultLocale: locale,
      },
    };
    const code = this.crypto.otp();
    await this.prisma.otpCode.create({
      data: { destination: input.email, purpose: "REGISTER", codeHash: this.codeHash(input.email, code), payload: this.crypto.encrypt(JSON.stringify(pending)), expiresAt },
    });
    await this.deliver(() => this.mail.sendOtp(input.email, code, locale, "register"));
    return ok;
  }

  /** Шаг 2: верный код → в одной транзакции пользователь, компания со всем нужным для первого чека, вход. */
  async registerConfirm(email: string, code: string, meta: RequestMeta): Promise<LoginResult> {
    const otp = await this.consumeCode(email, code, "REGISTER");
    if (!otp.payload) throw new AppError("code_expired", "Код устарел. Запросите новый.");
    const data = JSON.parse(this.crypto.decrypt(otp.payload)) as PendingRegistration;

    const userId = await this.prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new AppError("already_registered", "Этот адрес уже зарегистрирован. Войдите по паролю или коду из письма.", HttpStatus.CONFLICT);
      }
      // Телефон уникален среди пользователей; если он занят, он остаётся только в реквизитах компании.
      const phoneTaken = await tx.user.findUnique({ where: { phone: data.phone }, select: { id: true } });
      const user = await tx.user.create({
        data: { email, fullName: data.fullName, phone: phoneTaken ? null : data.phone, passwordHash: data.passwordHash, locale: data.locale, emailVerifiedAt: new Date() },
      });
      await this.organizations.createInTx(tx, { userId: user.id, ip: meta.ip, userAgent: meta.userAgent }, data.org);
      return user.id;
    });
    return this.completeLogin(userId, meta);
  }

  // ── Восстановление пароля ──

  /**
   * Шаг 1: код на почту. Ответ одинаков, есть аккаунт или нет, — по нему нельзя узнать, зарегистрирован ли адрес.
   * На несуществующий адрес письмо не уходит: иначе форму можно использовать для спама чужих ящиков.
   */
  async forgotPassword(email: string, locale: Locale | undefined, captchaToken: string, meta: RequestMeta): Promise<{ resendInSec: number; expiresInMin: number }> {
    const ok = { resendInSec: RESEND_AFTER_SEC, expiresInMin: env().OTP_TTL_MIN };
    await this.captcha.verify(captchaToken, meta.ip, "reset");
    await this.assertCodeRate(email, "PASSWORD_RESET");
    // Лимит писем с IP — до проверки адреса, иначе по ответу 429 можно отличить существующий аккаунт.
    this.abuse.assertCanSendMail(meta.ip);
    const expiresAt = new Date(Date.now() + env().OTP_TTL_MIN * 60_000);
    const user = await this.prisma.user.findUnique({ where: { email }, select: { locale: true, deletedAt: true } });
    if (!user || user.deletedAt) {
      // Запись нужна только для лимитов; код из неё не подобрать — хэш от случайного значения, и она уже погашена.
      await this.prisma.otpCode.create({ data: { destination: email, purpose: "PASSWORD_RESET", codeHash: this.crypto.hmac(this.crypto.randomToken()), expiresAt, consumedAt: new Date() } });
      return ok;
    }
    const code = this.crypto.otp();
    await this.prisma.otpCode.create({ data: { destination: email, purpose: "PASSWORD_RESET", codeHash: this.codeHash(email, code), expiresAt } });
    // Письмо уходит в фоне: время ответа не зависит от того, есть ли аккаунт.
    void this.mail.sendOtp(email, code, user.locale ?? locale ?? "ru", "reset").catch((e: unknown) => this.logger.warn(`Письмо со сменой пароля не ушло на ${email}: ${e instanceof Error ? e.message : e}`));
    return ok;
  }

  /**
   * Шаг 2: верный код → новый пароль. Все прежние сессии на всех устройствах закрываются —
   * если пароль меняют из-за взлома, злоумышленник теряет доступ сразу. Двухфакторная защита сохраняется.
   */
  async resetPassword(email: string, code: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    await this.consumeCode(email, code, "PASSWORD_RESET");
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) throw new AppError("code_expired", "Код устарел. Запросите новый.");
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await this.hashPassword(password), emailVerifiedAt: user.emailVerifiedAt ?? new Date() } });
    await this.tokens.revokeAll(user.id);
    this.abuse.loginSucceeded(email);
    return this.afterFirstFactor(user, meta);
  }

  // ── Пароль ──

  private hashPassword(password: string) {
    return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
  }

  /** Хэш-пустышка: для несуществующего адреса тратим столько же времени, чтобы по задержке нельзя было узнать, есть ли аккаунт. */
  private dummyHash?: Promise<string>;

  async passwordLogin(email: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    this.abuse.assertLoginAllowed(email);
    const user = await this.prisma.user.findUnique({ where: { email } });
    this.dummyHash ??= this.hashPassword(this.crypto.randomToken());
    const hash = user?.passwordHash && !user.deletedAt ? user.passwordHash : await this.dummyHash;
    const ok = (await argon2.verify(hash, password)) && !!user?.passwordHash && !user.deletedAt;
    if (!user || !ok) {
      this.abuse.loginFailed(email);
      throw new AppError("credentials_invalid", "Почта или пароль не подходят.", 401);
    }
    this.abuse.loginSucceeded(email);
    return this.afterFirstFactor(user, meta);
  }

  private async afterFirstFactor(user: { id: string; totpEnabledAt: Date | null; blockedAt?: Date | null }, meta: RequestMeta): Promise<LoginResult> {
    if (user.blockedAt) throw new AppError("user_blocked", "Аккаунт заблокирован администратором. Напишите в поддержку.", HttpStatus.FORBIDDEN);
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
      select: { id: true, email: true, phone: true, fullName: true, locale: true, totpEnabledAt: true, passwordHash: true, platformRole: true },
    });
    const memberships = await this.prisma.membership.findMany({
      where: { userId, status: "ACTIVE", deletedAt: null, organization: { deletedAt: null } },
      orderBy: { createdAt: "asc" },
      select: { id: true, isOwner: true, position: true, allBranches: true, organization: { select: { id: true, name: true, status: true, statusReason: true } }, role: { select: { id: true, name: true, permissions: true } }, branches: { select: { branchId: true } } },
    });
    const current = memberships.find((m) => m.organization.id === organizationId) ?? null;
    const subscription = current ? await this.plans.effective(current.organization.id) : null;
    const settings = await this.settings.get();
    return {
      user: { id: user.id, email: user.email, phone: user.phone, fullName: user.fullName, locale: user.locale, twoFactorEnabled: !!user.totpEnabledAt, hasPassword: !!user.passwordHash, platformRole: user.platformRole },
      organizations: memberships.map((m) => ({ id: m.organization.id, name: m.organization.name, role: m.role.name, isOwner: m.isOwner })),
      organization: current && { id: current.organization.id, name: current.organization.name, status: current.organization.status, statusReason: current.organization.statusReason },
      announcement: settings.announcement || null,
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

  /**
   * Задать или сменить пароль. Если пароль уже есть — нужен текущий: иначе любой, у кого в руках
   * открытое приложение, сменил бы пароль и забрал аккаунт. Остальные сессии после смены закрываются.
   */
  async setPassword(auth: AuthContext, password: string, currentPassword?: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { passwordHash: true } });
    if (user.passwordHash) {
      if (!currentPassword) throw new AppError("current_password_required", "Введите текущий пароль.", 400, { fields: { currentPassword: "Введите текущий пароль" } });
      if (!(await argon2.verify(user.passwordHash, currentPassword))) throw new AppError("current_password_invalid", "Текущий пароль неверный.", 400, { fields: { currentPassword: "Неверный пароль" } });
    }
    const passwordHash = await this.hashPassword(password);
    await this.prisma.user.update({ where: { id: auth.userId }, data: { passwordHash } });
    if (user.passwordHash) await this.tokens.revokeOthers(auth.userId, auth.sessionId);
    return { hasPassword: true };
  }

  /** Имя и телефон в профиле. */
  async updateProfile(auth: AuthContext, input: UpdateProfileInput) {
    const data: Prisma.UserUpdateInput = {};
    if (input.fullName !== undefined) data.fullName = input.fullName;
    if (input.phone !== undefined) data.phone = input.phone;
    try {
      await this.prisma.user.update({ where: { id: auth.userId }, data });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new AppError("phone_taken", "Этот телефон уже указан у другого пользователя.", 409, { fields: { phone: "Телефон занят" } });
      throw e;
    }
    return this.me(auth.userId, auth.orgId);
  }

  /** Выйти на всех устройствах, кроме этого (потерянный телефон, чужой компьютер). */
  async logoutOthers(auth: AuthContext) {
    const count = await this.tokens.revokeOthers(auth.userId, auth.sessionId);
    return { revoked: count };
  }

  logout(auth: AuthContext) {
    return this.tokens.revoke(auth.sessionId);
  }
}
