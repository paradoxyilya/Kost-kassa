import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { PrismaService } from "../infra/prisma.service";
import { AuthContext, IS_PUBLIC, NEEDS_ORG, PERMISSIONS, PLATFORM_ROLES_KEY } from "./auth-context";
import { AppError, forbidden, unauthorized } from "./errors";

export interface AccessPayload {
  typ: "access";
  sub: string;
  sid: string;
  org?: string;
  mid?: string;
}

/**
 * Глобальный guard: проверяет токен, сессию и членство в организации,
 * затем — права, указанные на обработчике. Права читаются из базы на каждый запрос,
 * поэтому отзыв роли или блокировка сотрудника действуют сразу.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { auth?: AuthContext }>();
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized("Войдите, чтобы продолжить.");

    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(header.slice(7));
    } catch {
      throw unauthorized();
    }
    if (payload.typ !== "access") throw unauthorized();

    const [session, membership] = await Promise.all([
      this.prisma.session.findUnique({ where: { id: payload.sid }, select: { revokedAt: true, expiresAt: true, userId: true, user: { select: { blockedAt: true, platformRole: true } } } }),
      payload.mid
        ? this.prisma.membership.findFirst({
            where: { id: payload.mid, userId: payload.sub, organizationId: payload.org, status: "ACTIVE", deletedAt: null, organization: { deletedAt: null } },
            select: { id: true, organizationId: true, isOwner: true, allBranches: true, role: { select: { permissions: true } }, branches: { select: { branchId: true } }, organization: { select: { status: true, statusReason: true } } },
          })
        : null,
    ]);
    // Блокировка пользователя действует сразу, даже для уже выданных токенов; сообщаем о ней раньше, чем об отозванной сессии.
    if (session?.userId === payload.sub && session.user.blockedAt) throw new AppError("user_blocked", "Аккаунт заблокирован администратором. Напишите в поддержку.", 401);
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== payload.sub) throw unauthorized();
    if (payload.mid && !membership) throw new AppError("membership_revoked", "Доступ к этой компании закрыт. Обратитесь к владельцу.", 401);

    const auth: AuthContext = {
      userId: payload.sub,
      sessionId: payload.sid,
      orgId: membership?.organizationId ?? null,
      membershipId: membership?.id ?? null,
      isOwner: membership?.isOwner ?? false,
      permissions: new Set(membership?.role.permissions ?? []),
      allBranches: membership ? membership.isOwner || membership.allBranches : false,
      branchIds: membership?.branches.map((b) => b.branchId) ?? [],
      ip: req.ip,
      userAgent: req.headers["user-agent"]?.slice(0, 300),
      platformRole: session.user.platformRole,
    };
    req.auth = auth;

    const roles = this.reflector.getAllAndOverride<string[] | undefined>(PLATFORM_ROLES_KEY, targets);
    if (roles?.length && (!auth.platformRole || !roles.includes(auth.platformRole))) throw new AppError("forbidden", "Раздел доступен только администраторам платформы.", 403);

    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS, targets);
    const needsOrg = required !== undefined || this.reflector.getAllAndOverride<boolean>(NEEDS_ORG, targets);
    if (needsOrg && !auth.orgId) throw new AppError("no_organization", "Сначала создайте компанию или примите приглашение.", 403);
    // Заблокированная компания: данные недоступны никому из сотрудников, пока администратор платформы не снимет блокировку.
    if (needsOrg && membership?.organization.status === "BLOCKED") {
      throw new AppError("organization_blocked", `Компания заблокирована${membership.organization.statusReason ? `: ${membership.organization.statusReason}` : ""}. Напишите в поддержку.`, 403);
    }
    if (required?.length && !auth.isOwner && !required.every((code) => auth.permissions.has(code))) throw forbidden();
    return true;
  }
}
