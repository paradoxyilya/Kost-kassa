import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiQuery, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { PrismaService } from "../../infra/prisma.service";

@ApiTags("Журнал действий")
@ApiBearerAuth()
@Controller("audit-log")
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequirePermission("staff.audit.view")
  @ApiQuery({ name: "cursor", required: false })
  @ApiQuery({ name: "limit", required: false })
  async list(@Auth() auth: OrgContext, @Query("cursor") cursor?: string, @Query("limit") limitRaw?: string) {
    const limit = Math.min(Math.max(Number(limitRaw) || 50, 1), 200);
    const db = this.prisma.forOrg(auth.orgId);
    const rows = await db.auditLog.findMany({
      where: cursor ? { id: { lt: cursor } } : {},
      orderBy: { id: "desc" }, // UUID v7 упорядочен по времени
      take: limit + 1,
    });
    const page = rows.slice(0, limit);
    const actorIds = [...new Set(page.map((r) => r.actorId).filter((x): x is string => !!x))];
    const actors = await db.membership.findMany({ where: { id: { in: actorIds } }, select: { id: true, user: { select: { fullName: true, email: true } } } });
    const names = new Map(actors.map((a) => [a.id, a.user.fullName || a.user.email]));
    return {
      items: page.map((r) => ({ id: r.id, action: r.action, entityType: r.entityType, entityId: r.entityId, changes: r.changes, actor: r.actorId ? (names.get(r.actorId) ?? null) : null, createdAt: r.createdAt })),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  }
}
