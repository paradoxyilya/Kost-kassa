import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { PermissionCode } from "@kassa/shared";

/** Кто делает запрос. Собирается в AuthGuard из токена и базы на каждый запрос. */
export interface AuthContext {
  userId: string;
  sessionId: string;
  orgId: string | null;
  membershipId: string | null;
  isOwner: boolean;
  permissions: ReadonlySet<string>;
  allBranches: boolean;
  branchIds: string[];
  ip?: string;
  userAgent?: string;
}

/** Контекст с выбранной организацией — после @InOrganization() или @RequirePermission(). */
export type OrgContext = AuthContext & { orgId: string; membershipId: string };

export const IS_PUBLIC = "auth:public";
export const NEEDS_ORG = "auth:org";
export const PERMISSIONS = "auth:permissions";

/** Эндпоинт без авторизации. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Нужна выбранная организация, конкретное право не требуется. */
export const InOrganization = () => SetMetadata(NEEDS_ORG, true);
/** Нужны все перечисленные права. Владелец проходит всегда. */
export const RequirePermission = (...codes: PermissionCode[]) => SetMetadata(PERMISSIONS, codes);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => ctx.switchToHttp().getRequest().auth);

export const can = (auth: AuthContext, code: PermissionCode) => auth.isOwner || auth.permissions.has(code);
