import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { AuditService, diff } from "../../common/audit.service";
import { InviteStaffDto, UpdateStaffDto } from "../../common/dto";
import { AppError, notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { MailService } from "../../infra/mail/mail.service";
import { PrismaService, TenantClient } from "../../infra/prisma.service";

const select = {
  id: true,
  status: true,
  isOwner: true,
  position: true,
  allBranches: true,
  baseSalary: true,
  salesPercentBp: true,
  serviceOrderPercentBp: true,
  hiredAt: true,
  createdAt: true,
  user: { select: { id: true, email: true, phone: true, fullName: true, lastLoginAt: true } },
  role: { select: { id: true, name: true } },
  branches: { select: { branchId: true } },
} as const;

@ApiTags("Сотрудники")
@ApiBearerAuth()
@Controller("staff")
export class StaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlanLimitsService,
    private readonly mail: MailService,
  ) {}

  private async checkRefs(db: TenantClient, roleId?: string, branchIds?: string[]) {
    if (roleId) {
      const role = await db.role.findFirst({ where: { id: roleId, deletedAt: null } });
      if (!role) throw notFound("Роль");
      if (role.isSystem && role.name === "Владелец") throw new AppError("owner_role_locked", "Роль владельца назначить нельзя — владелец у компании один.");
    }
    if (branchIds?.length) {
      const found = await db.branch.count({ where: { id: { in: branchIds }, deletedAt: null } });
      if (found !== new Set(branchIds).size) throw notFound("Филиал");
    }
  }

  @Get()
  @RequirePermission("staff.view")
  async list(@Auth() auth: OrgContext) {
    const rows = await this.prisma.forOrg(auth.orgId).membership.findMany({ where: { deletedAt: null }, orderBy: [{ isOwner: "desc" }, { createdAt: "asc" }], select });
    return rows.map(({ branches, ...m }) => ({ ...m, branchIds: branches.map((b) => b.branchId) }));
  }

  @Post("invite")
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Пригласить сотрудника по почте. Лимит сотрудников зависит от тарифа" })
  async invite(@Auth() auth: OrgContext, @Body() dto: InviteStaffDto) {
    const db = this.prisma.forOrg(auth.orgId);
    await this.checkRefs(db, dto.roleId, dto.branchIds);

    const existingUser = await this.prisma.user.findUnique({ where: { email: dto.email } });
    const existing = existingUser && (await db.membership.findFirst({ where: { userId: existingUser.id } }));
    if (existing && !existing.deletedAt) throw new AppError("already_member", "Сотрудник с такой почтой уже есть в компании.", 409);
    if (!existing || existing.deletedAt) await this.plans.assertCanAdd(auth.orgId, "employees");

    const membership = await this.prisma.$transaction(async (tx) => {
      const user = existingUser ?? (await tx.user.create({ data: { email: dto.email, fullName: dto.fullName } }));
      if (existingUser && !existingUser.fullName) await tx.user.update({ where: { id: user.id }, data: { fullName: dto.fullName } });
      const data = { roleId: dto.roleId, position: dto.position ?? null, allBranches: dto.allBranches, status: "INVITED" as const, deletedAt: null, firedAt: null };
      const m = existing
        ? await tx.membership.update({ where: { id: existing.id }, data: { ...data, branches: { deleteMany: {}, create: dto.branchIds.map((branchId) => ({ branchId })) } }, select })
        : await tx.membership.create({ data: { organizationId: auth.orgId, userId: user.id, ...data, branches: { create: dto.branchIds.map((branchId) => ({ branchId })) } }, select });
      await this.audit.log(auth, "staff.invite", { type: "Membership", id: m.id }, { email: dto.email, role: m.role.name }, tx);
      return m;
    });

    const [org, inviter] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { name: true, defaultLocale: true } }),
      this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { fullName: true, email: true } }),
    ]);
    // Письмо не должно ломать приглашение: сотрудник всё равно сможет войти по своей почте.
    const mailed = await this.mail
      .sendInvite(dto.email, { organization: org.name, inviter: inviter.fullName || inviter.email, role: membership.role.name, locale: existingUser?.locale ?? org.defaultLocale })
      .then(() => true)
      .catch(() => false);

    const { branches, ...rest } = membership;
    return { ...rest, branchIds: branches.map((b) => b.branchId), inviteSent: mailed };
  }

  @Patch(":id")
  @RequirePermission("staff.manage")
  async update(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateStaffDto) {
    const db = this.prisma.forOrg(auth.orgId);
    const before = await db.membership.findFirst({ where: { id, deletedAt: null }, include: { branches: true } });
    if (!before) throw notFound("Сотрудник");
    if (before.isOwner && (dto.roleId || dto.status)) throw new AppError("owner_locked", "Роль и статус владельца изменить нельзя.");
    if (id === auth.membershipId && (dto.roleId || dto.status)) throw new AppError("self_locked", "Свою роль и статус изменить нельзя — попросите владельца.");
    if (dto.status === "ACTIVE" && before.status === "INVITED") throw new AppError("invite_pending", "Сотрудник ещё не принял приглашение — он станет активным после первого входа.");
    await this.checkRefs(db, dto.roleId, dto.branchIds);

    const { branchIds, baseSalary, ...rest } = dto;
    const updated = await db.membership.update({
      where: { id },
      data: {
        ...rest,
        ...(baseSalary !== undefined ? { baseSalary: BigInt(baseSalary) } : {}),
        ...(branchIds ? { branches: { deleteMany: {}, create: branchIds.map((branchId) => ({ branchId })) } } : {}),
      },
      select,
    });
    const changes = diff({ ...before, baseSalary: Number(before.baseSalary), branchIds: before.branches.map((b) => b.branchId).sort() } as Record<string, unknown>, { ...dto, ...(branchIds ? { branchIds: [...branchIds].sort() } : {}) });
    if (changes) await this.audit.log(auth, "staff.update", { type: "Membership", id }, changes);
    const { branches, ...m } = updated;
    return { ...m, branchIds: branches.map((b) => b.branchId) };
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("staff.manage")
  @ApiOperation({ summary: "Уволить сотрудника: доступ закрывается сразу, история сохраняется" })
  async remove(@Auth() auth: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const db = this.prisma.forOrg(auth.orgId);
    const m = await db.membership.findFirst({ where: { id, deletedAt: null }, include: { user: { select: { email: true } } } });
    if (!m) throw notFound("Сотрудник");
    if (m.isOwner) throw new AppError("owner_locked", "Владельца удалить нельзя.");
    if (id === auth.membershipId) throw new AppError("self_locked", "Себя удалить нельзя.");
    await db.membership.update({ where: { id }, data: { deletedAt: new Date(), firedAt: new Date(), status: "SUSPENDED" } });
    await this.audit.log(auth, "staff.remove", { type: "Membership", id }, { email: m.user.email });
  }
}
