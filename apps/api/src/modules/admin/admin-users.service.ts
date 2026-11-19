import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AdminUserListInput } from "@kassa/shared";
import { env } from "../../config/env";
import type { AuthContext } from "../../common/auth-context";
import { AppError, notFound } from "../../common/errors";
import { CryptoService } from "../../infra/crypto.service";
import { MailService } from "../../infra/mail/mail.service";
import { PrismaService } from "../../infra/prisma.service";
import { otpCodeHash } from "../auth/auth.service";
import { AdminAuditService } from "./admin-audit.service";

/** Пользователи всей платформы. Пароли и коды админ не видит и не задаёт — только отправляет письмо для смены пароля. */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly mail: MailService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(input: AdminUserListInput) {
    const q = input.q?.trim();
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(input.filter === "blocked" ? { blockedAt: { not: null } } : {}),
      ...(input.filter === "superadmin" ? { platformRole: "SUPERADMIN" } : {}),
      ...(input.filter === "no_org" ? { memberships: { none: { deletedAt: null } } } : {}),
      ...(q
        ? { OR: [{ email: { contains: q, mode: "insensitive" } }, { fullName: { contains: q, mode: "insensitive" } }, { phone: { contains: q.replace(/[\s()-]/g, "") } }, { memberships: { some: { deletedAt: null, organization: { OR: [{ name: { contains: q, mode: "insensitive" } }, { bin: { startsWith: q } }] } } } }] }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          platformRole: true,
          blockedAt: true,
          blockReason: true,
          totpEnabledAt: true,
          passwordHash: true,
          lastLoginAt: true,
          createdAt: true,
          memberships: {
            where: { deletedAt: null },
            select: { id: true, isOwner: true, status: true, role: { select: { id: true, name: true } }, organization: { select: { id: true, name: true, status: true } } },
          },
        },
      }),
    ]);
    return {
      total,
      page: input.page,
      pageSize: input.pageSize,
      items: rows.map(({ passwordHash, totpEnabledAt, ...u }) => ({ ...u, hasPassword: !!passwordHash, twoFactorEnabled: !!totpEnabledAt })),
    };
  }

  private async find(id: string) {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw notFound("Пользователь");
    return user;
  }

  async setBlocked(auth: AuthContext, id: string, blocked: boolean, reason?: string) {
    if (id === auth.userId) throw new AppError("self_action", "Нельзя заблокировать самого себя.");
    const user = await this.find(id);
    if (!!user.blockedAt === blocked) return { id, blocked };
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: blocked ? { blockedAt: new Date(), blockReason: reason ?? null } : { blockedAt: null, blockReason: null } });
      // Блокировка завершает все сессии: ни один уже выданный токен больше не обновится.
      if (blocked) await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(auth, blocked ? "user.block" : "user.unblock", { type: "User", id }, { changes: { email: user.email }, reason }, tx);
    });
    return { id, blocked };
  }

  async setPlatformRole(auth: AuthContext, id: string, platformRole: "SUPERADMIN" | null) {
    if (id === auth.userId) throw new AppError("self_action", "Свою роль администратора платформы изменить нельзя — попросите другого администратора.");
    const user = await this.find(id);
    if (user.platformRole === platformRole) return { id, platformRole };
    if (platformRole && user.blockedAt) throw new AppError("user_blocked", "Сначала разблокируйте пользователя.");
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { platformRole } });
      await this.audit.log(auth, platformRole ? "user.superadmin.grant" : "user.superadmin.revoke", { type: "User", id }, { changes: { email: user.email, before: user.platformRole, after: platformRole } }, tx);
    });
    return { id, platformRole };
  }

  /**
   * Сброс пароля: на почту пользователя уходит код, по которому он сам задаёт новый пароль на странице входа.
   * Все текущие сессии пользователя завершаются — если аккаунт взломан, доступ теряется сразу.
   */
  async resetPassword(auth: AuthContext, id: string) {
    const user = await this.find(id);
    if (user.blockedAt) throw new AppError("user_blocked", "Пользователь заблокирован — сначала снимите блокировку.");
    const code = this.crypto.otp();
    await this.prisma.$transaction(async (tx) => {
      await tx.otpCode.create({ data: { destination: user.email, purpose: "PASSWORD_RESET", codeHash: otpCodeHash(this.crypto, user.email, code), expiresAt: new Date(Date.now() + env().OTP_TTL_MIN * 60_000) } });
      await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(auth, "user.password.reset", { type: "User", id }, { changes: { email: user.email } }, tx);
    });
    try {
      await this.mail.sendOtp(user.email, code, user.locale, "reset");
    } catch {
      throw new AppError("mail_failed", "Сессии завершены, но письмо не отправилось. Проверьте настройки почты.", HttpStatus.BAD_GATEWAY);
    }
    return { sent: true };
  }
}
