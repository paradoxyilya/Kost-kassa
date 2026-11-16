import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { BranchInput } from "@kassa/shared";
import { Auth, InOrganization, OrgContext, RequirePermission } from "../../common/auth-context";
import { AuditService, diff } from "../../common/audit.service";
import { BranchDto } from "../../common/dto";
import { AppError, notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { PrismaService } from "../../infra/prisma.service";

@ApiTags("Филиалы")
@ApiBearerAuth()
@Controller("branches")
export class BranchesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlanLimitsService,
  ) {}

  /** Сотрудник видит только свои филиалы; владелец и роли «вся сеть» — все. */
  @Get()
  @InOrganization()
  list(@Auth() auth: OrgContext) {
    return this.prisma.forOrg(auth.orgId).branch.findMany({
      where: { deletedAt: null, ...(auth.allBranches ? {} : { id: { in: auth.branchIds } }) },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, address: true, phone: true, isActive: true, _count: { select: { warehouses: { where: { deletedAt: null } }, cashRegisters: { where: { deletedAt: null } }, members: true } } },
    });
  }

  @Post()
  @RequirePermission("settings.branch.manage")
  async create(@Auth() auth: OrgContext, @Body() dto: BranchDto) {
    await this.plans.assertCanAdd(auth.orgId, "branches");
    const input: BranchInput = dto;
    return this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.create({ data: { organizationId: auth.orgId, name: input.name, address: input.address, phone: input.phone } });
      await tx.warehouse.create({ data: { organizationId: auth.orgId, branchId: branch.id, name: "Основной склад" } });
      await this.audit.log(auth, "branch.create", { type: "Branch", id: branch.id }, { name: branch.name }, tx);
      return branch;
    });
  }

  @Patch(":id")
  @RequirePermission("settings.branch.manage")
  async update(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: BranchDto) {
    const db = this.prisma.forOrg(auth.orgId);
    const before = await db.branch.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw notFound("Филиал");
    const branch = await db.branch.update({ where: { id }, data: { name: dto.name, address: dto.address, phone: dto.phone } });
    const changes = diff(before, dto);
    if (changes) await this.audit.log(auth, "branch.update", { type: "Branch", id }, changes);
    return branch;
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("settings.branch.manage")
  async remove(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const db = this.prisma.forOrg(auth.orgId);
    const branch = await db.branch.findFirst({ where: { id, deletedAt: null } });
    if (!branch) throw notFound("Филиал");
    if ((await db.branch.count({ where: { deletedAt: null } })) <= 1) throw new AppError("last_branch", "Нельзя удалить единственный филиал.");
    await db.branch.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await this.audit.log(auth, "branch.delete", { type: "Branch", id }, { name: branch.name });
  }
}
