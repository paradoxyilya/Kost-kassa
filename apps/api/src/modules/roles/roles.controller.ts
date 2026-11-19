import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, SYSTEM_ROLES } from "@kassa/shared";
import { Auth, InOrganization, OrgContext, RequirePermission } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { RoleDto } from "../../common/dto";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";

const KNOWN = new Set<string>(ALL_PERMISSIONS);
const OWNER_ROLE = SYSTEM_ROLES[0].name;
const SYSTEM_ROLE_ORDER = new Map(SYSTEM_ROLES.map((r, i) => [r.name, i]));

function clean(permissions: string[]): string[] {
  const unknown = permissions.filter((p) => !KNOWN.has(p));
  if (unknown.length) throw new AppError("validation", "Проверьте заполнение полей", 400, { fields: { permissions: `Неизвестные права: ${unknown.join(", ")}` } });
  return [...new Set(permissions)].sort();
}

@ApiTags("Роли и права")
@ApiBearerAuth()
@Controller()
export class RolesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get("permissions")
  @InOrganization()
  @ApiOperation({ summary: "Каталог прав по группам" })
  catalog() {
    return PERMISSION_GROUPS;
  }

  @Get("roles")
  @RequirePermission("staff.view")
  async list(@Auth() auth: OrgContext) {
    const roles = await this.prisma.forOrg(auth.orgId).role.findMany({
      where: { deletedAt: null },
      orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }],
      select: { id: true, name: true, isSystem: true, permissions: true, _count: { select: { memberships: { where: { deletedAt: null } } } } },
    });
    // Системные роли создаются одним запросом с одинаковым createdAt — их порядок задаём явно, как в SYSTEM_ROLES.
    const rank = (r: { isSystem: boolean; name: string }) => (r.isSystem ? SYSTEM_ROLE_ORDER.get(r.name) ?? SYSTEM_ROLES.length : SYSTEM_ROLES.length + 1);
    return roles
      .map((r, i) => ({ r, i }))
      .sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i)
      .map(({ r: { _count, ...r } }) => ({ ...r, isOwnerRole: r.isSystem && r.name === OWNER_ROLE, members: _count.memberships }));
  }

  @Post("roles")
  @RequirePermission("staff.role.manage")
  async create(@Auth() auth: OrgContext, @Body() dto: RoleDto) {
    const role = await this.prisma.forOrg(auth.orgId).role.create({ data: { organizationId: auth.orgId, name: dto.name, permissions: clean(dto.permissions) } });
    await this.audit.log(auth, "role.create", { type: "Role", id: role.id }, { name: role.name, permissions: role.permissions });
    return role;
  }

  @Patch("roles/:id")
  @RequirePermission("staff.role.manage")
  async update(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: RoleDto) {
    const db = this.prisma.forOrg(auth.orgId);
    const before = await db.role.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound("Роль");
    if (before.isSystem && before.name === OWNER_ROLE) throw new AppError("owner_role_locked", "Роль владельца изменить нельзя — у владельца всегда полный доступ.");
    const permissions = clean(dto.permissions);
    const role = await db.role.update({ where: { id }, data: { name: before.isSystem ? before.name : dto.name, permissions } });
    const added = permissions.filter((p) => !before.permissions.includes(p));
    const removed = before.permissions.filter((p) => !permissions.includes(p));
    if (added.length || removed.length || role.name !== before.name) {
      await this.audit.log(auth, "role.update", { type: "Role", id }, { name: role.name, added, removed });
    }
    return role;
  }

  @Delete("roles/:id")
  @HttpCode(204)
  @RequirePermission("staff.role.manage")
  async remove(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const db = this.prisma.forOrg(auth.orgId);
    const role = await db.role.findFirst({ where: { id, deletedAt: null }, include: { _count: { select: { memberships: { where: { deletedAt: null } } } } } });
    if (!role) throw notFound("Роль");
    if (role.isSystem) throw new AppError("system_role", "Системную роль удалить нельзя. Можно изменить её права.");
    if (role._count.memberships > 0) throw new AppError("role_in_use", `Эта роль назначена сотрудникам: ${role._count.memberships}. Сначала переведите их на другую роль.`);
    // Имя освобождается, чтобы роль с таким названием можно было создать заново.
    await db.role.update({ where: { id }, data: { deletedAt: new Date(), name: `${role.name} (удалена ${Date.now()})` } });
    await this.audit.log(auth, "role.delete", { type: "Role", id }, { name: role.name });
  }
}
