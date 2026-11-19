import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { PermissionCode, PlatformRoleCode } from "@kassa/shared";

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
  /** Роль на уровне платформы (SUPERADMIN) — не даёт доступа к данным компаний через обычные маршруты. */
  platformRole: string | null;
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

export const PLATFORM_ROLES_KEY = "auth:platform-roles";
/**
 * Нужна роль платформы, например @Roles("SUPERADMIN"). Проверяется по базе на каждый запрос,
 * поэтому снятие роли действует сразу. Роли внутри компании — через @RequirePermission.
 */
export const Roles = (...roles: PlatformRoleCode[]) => SetMetadata(PLATFORM_ROLES_KEY, roles);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => ctx.switchToHttp().getRequest().auth);

export const can = (auth: AuthContext, code: PermissionCode) => auth.isOwner || auth.permissions.has(code);
