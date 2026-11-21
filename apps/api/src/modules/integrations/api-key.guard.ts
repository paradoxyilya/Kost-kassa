import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { ApiScope } from "@kassa/shared";
import { PrismaService } from "../../infra/prisma.service";
import { CryptoService } from "../../infra/crypto.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AppError, unauthorized } from "../../common/errors";

export const API_SCOPE = "api:scope";
// какое право ключа нужно ручке
export const NeedScope = (scope: ApiScope) => SetMetadata(API_SCOPE, scope);

export interface ApiCaller {
  orgId: string;
  keyId: string;
  scopes: string[];
}
export const ApiAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): ApiCaller => ctx.switchToHttp().getRequest().apiCaller);

export const API_KEY_PREFIX = "kassa_";

// ключ берём из "Authorization: Bearer kassa_..." или "X-Api-Key". в базе только hmac от ключа
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: PrismaService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<Request & { apiCaller?: ApiCaller }>();
    const raw = (req.headers["x-api-key"] as string | undefined) ?? (req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined);
    if (!raw?.startsWith(API_KEY_PREFIX)) throw unauthorized("Нужен API-ключ: заголовок Authorization: Bearer kassa_...");
    const key = await this.db.apiKey.findUnique({ where: { keyHash: this.crypto.hmac(raw) }, select: { id: true, organizationId: true, scopes: true, revokedAt: true, lastUsedAt: true, organization: { select: { status: true, deletedAt: true } } } });
    if (!key || key.revokedAt || key.organization.deletedAt) throw unauthorized("Ключ не найден или отозван.");
    if (key.organization.status === "BLOCKED") throw new AppError("organization_blocked", "Компания заблокирована.", 403);
    await this.plans.assertFeature(key.organizationId, "publicApi");
    const scope = this.reflector.get<ApiScope | undefined>(API_SCOPE, ctx.getHandler());
    if (scope && !key.scopes.includes(scope)) throw new AppError("forbidden", `У ключа нет права ${scope}.`, 403);
    // время последнего использования пишем не чаще раза в минуту, чтобы не долбить базу
    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) void this.db.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
    req.apiCaller = { orgId: key.organizationId, keyId: key.id, scopes: key.scopes };
    return true;
  }
}
