import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { PermissionCode, PlatformRoleCode } from "@kassa/shared";

// кто делает запрос, собирается в AuthGuard на каждый запрос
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
  // роль платформы (SUPERADMIN), к данным компаний через обычные роуты она не пускает
  platformRole: string | null;
}

// то же, но компания уже выбрана
export type OrgContext = AuthContext & { orgId: string; membershipId: string };

export const IS_PUBLIC = "auth:public";
export const NEEDS_ORG = "auth:org";
export const PERMISSIONS = "auth:permissions";

// без авторизации
export const Public = () => SetMetadata(IS_PUBLIC, true);
// нужна выбранная компания, права не важны
export const InOrganization = () => SetMetadata(NEEDS_ORG, true);
// нужны все эти права (владельца пускаем всегда)
export const RequirePermission = (...codes: PermissionCode[]) => SetMetadata(PERMISSIONS, codes);

export const PLATFORM_ROLES_KEY = "auth:platform-roles";
// нужна роль платформы, напр. @Roles("SUPERADMIN"). смотрим в базу каждый раз,
// так что если роль сняли, сразу не пустит. роли в компании это @RequirePermission
export const Roles = (...roles: PlatformRoleCode[]) => SetMetadata(PLATFORM_ROLES_KEY, roles);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => ctx.switchToHttp().getRequest().auth);

export const can = (auth: AuthContext, code: PermissionCode) => auth.isOwner || auth.permissions.has(code);
