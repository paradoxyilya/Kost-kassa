import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PLANS, SYSTEM_ROLES, type AdminOrgListInput } from "@kassa/shared";
import type { AuthContext } from "../../common/auth-context";
import { AppError, notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { PrismaService } from "../../infra/prisma.service";
import { AdminAuditService } from "./admin-audit.service";

const DAY = 86_400_000;

/**
 * Компании (арендаторы) глазами администратора платформы.
 * Работает с базовым клиентом Prisma без фильтра по организации — поэтому доступен только через @Roles("SUPERADMIN").
 * Данные компаний здесь только читаются; меняются лишь статус, тариф и роли сотрудников — и всё пишется в журнал.
 */
@Injectable()
export class AdminOrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanLimitsService,
    private readonly audit: AdminAuditService,
  ) {}

  async list(input: AdminOrgListInput) {
    const q = input.q?.trim();
    const where: Prisma.OrganizationWhereInput = {
      deletedAt: null,
      ...(input.status ? { status: input.status } : {}),
      ...(input.plan ? { subscription: { plan: { code: input.plan } } } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { legalName: { contains: q, mode: "insensitive" } },
              ...(/^\d{3,12}$/.test(q) ? [{ bin: { startsWith: q } }] : []),
              { email: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select: {
          id: true,
          name: true,
          bin: true,
          status: true,
          statusReason: true,
          taxRegime: true,
          createdAt: true,
          subscription: { select: { status: true, trialEndsAt: true, currentPeriodEnd: true, plan: { select: { code: true, name: true } } } },
          memberships: { where: { isOwner: true, deletedAt: null }, take: 1, select: { user: { select: { email: true, fullName: true } } } },
          _count: { select: { memberships: { where: { deletedAt: null } }, cashRegisters: { where: { deletedAt: null } } } },
        },
      }),
    ]);
    return {
      total,
      page: input.page,
      pageSize: input.pageSize,
      items: rows.map(({ memberships, _count, ...o }) => ({ ...o, owner: memberships[0]?.user ?? null, employees: _count.memberships, registers: _count.cashRegisters })),
    };
  }

  private async find(id: string) {
    const org = await this.prisma.organization.findFirst({ where: { id, deletedAt: null } });
    if (!org) throw notFound("Компания");
    return org;
  }

  /** Системные роли, появившиеся после создания компании (например, «Бухгалтер»), досоздаются при обращении. */
  private async ensureSystemRoles(organizationId: string) {
    await this.prisma.role.createMany({
      data: SYSTEM_ROLES.map((r) => ({ organizationId, name: r.name, isSystem: true, permissions: r.permissions })),
      skipDuplicates: true,
    });
  }

  async details(id: string) {
    const org = await this.find(id);
    await this.ensureSystemRoles(id);
    const since = new Date(Date.now() - DAY);
    const [effective, usage, subscription, registers, members, roles, shifts, sales, salesToday, audit, adminActions] = await Promise.all([
      this.plans.effective(id),
      this.plans.usage(id),
      this.prisma.subscription.findUnique({ where: { organizationId: id }, include: { plan: { select: { code: true, name: true } } } }),
      this.prisma.cashRegister.findMany({
        where: { organizationId: id, deletedAt: null },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          isActive: true,
          ofdProvider: true,
          registrationNumber: true,
          serialNumber: true,
          branch: { select: { name: true } },
          shifts: { orderBy: { openedAt: "desc" }, take: 1, select: { number: true, status: true, openedAt: true, closedAt: true } },
        },
      }),
      this.prisma.membership.findMany({
        where: { organizationId: id, deletedAt: null },
        orderBy: [{ isOwner: "desc" }, { createdAt: "asc" }],
        select: { id: true, isOwner: true, status: true, position: true, createdAt: true, role: { select: { id: true, name: true } }, user: { select: { id: true, email: true, fullName: true, phone: true, blockedAt: true, lastLoginAt: true } } },
      }),
      this.prisma.role.findMany({ where: { organizationId: id, deletedAt: null }, orderBy: [{ isSystem: "desc" }, { name: "asc" }], select: { id: true, name: true, isSystem: true } }),
      this.prisma.shift.findMany({
        where: { organizationId: id },
        orderBy: { openedAt: "desc" },
        take: 10,
        select: { id: true, number: true, status: true, openedAt: true, closedAt: true, register: { select: { name: true } }, openedBy: { select: { user: { select: { fullName: true, email: true } } } } },
      }),
      this.prisma.sale.findMany({
        where: { organizationId: id, status: "COMPLETED" },
        orderBy: { completedAt: "desc" },
        take: 10,
        select: { id: true, number: true, type: true, total: true, completedAt: true, register: { select: { name: true } }, fiscalReceipt: { select: { status: true } } },
      }),
      this.prisma.sale.aggregate({ where: { organizationId: id, status: "COMPLETED", completedAt: { gte: since } }, _count: true, _sum: { total: true } }),
      this.prisma.auditLog.findMany({ where: { organizationId: id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, action: true, entityType: true, createdAt: true, ip: true } }),
      this.prisma.adminAuditLog.findMany({ where: { orgRef: id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, action: true, reason: true, changes: true, createdAt: true, admin: { select: { email: true } } } }),
    ]);
    return {
      organization: org,
      subscription: subscription && { status: subscription.status, plan: subscription.plan, trialEndsAt: subscription.trialEndsAt, currentPeriodEnd: subscription.currentPeriodEnd },
      effectivePlan: { code: effective.plan.code, name: effective.plan.name, status: effective.status, trialDaysLeft: effective.trialDaysLeft },
      usage,
      registers: registers.map(({ shifts: s, ...r }) => ({ ...r, lastShift: s[0] ?? null })),
      members,
      roles,
      shifts,
      sales,
      today: { receipts: salesToday._count, revenue: Number(salesToday._sum.total ?? 0) },
      audit,
      adminActions,
    };
  }

  async setStatus(auth: AuthContext, id: string, status: "ACTIVE" | "PENDING" | "BLOCKED", reason?: string) {
    const org = await this.find(id);
    if (org.status === status) return org;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.organization.update({ where: { id }, data: { status, statusReason: status === "ACTIVE" ? null : (reason ?? null), statusChangedAt: new Date() } });
      const action = status === "BLOCKED" ? "organization.block" : status === "ACTIVE" ? (org.status === "BLOCKED" ? "organization.unblock" : "organization.approve") : "organization.moderate";
      await this.audit.log(auth, action, { type: "Organization", id, orgRef: id }, { changes: { before: { status: org.status }, after: { status } }, reason }, tx);
      return updated;
    });
  }

  /** Смена тарифа: оплаченный период в месяцах, продление пробного периода или бесплатный тариф. */
  async setPlan(auth: AuthContext, id: string, input: { plan: "FREE" | "STANDARD" | "UNLIMITED"; months?: number; trialDays?: number; reason?: string }) {
    await this.find(id);
    if (input.plan !== "FREE" && !input.months && !input.trialDays) {
      throw new AppError("validation", "Проверьте заполнение полей", HttpStatus.BAD_REQUEST, { fields: { months: "Укажите оплаченный период или продление пробного периода" } });
    }
    const plan = await this.prisma.plan.findUniqueOrThrow({ where: { code: input.plan } });
    const now = new Date();
    const data: Prisma.SubscriptionUncheckedUpdateInput =
      input.plan === "FREE"
        ? { planId: plan.id, status: "ACTIVE", trialEndsAt: null, currentPeriodStart: now, currentPeriodEnd: null, cancelledAt: null }
        : input.trialDays
          ? { planId: plan.id, status: "TRIAL", trialEndsAt: new Date(now.getTime() + input.trialDays * DAY), currentPeriodStart: null, currentPeriodEnd: null }
          : { planId: plan.id, status: "ACTIVE", trialEndsAt: null, currentPeriodStart: now, currentPeriodEnd: new Date(new Date(now).setMonth(now.getMonth() + input.months!)), cancelledAt: null };
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.subscription.findUnique({ where: { organizationId: id }, include: { plan: { select: { code: true } } } });
      const sub = await tx.subscription.upsert({
        where: { organizationId: id },
        create: { ...(data as Omit<Prisma.SubscriptionUncheckedCreateInput, "organizationId">), organizationId: id, planId: plan.id },
        update: data,
        include: { plan: { select: { code: true, name: true } } },
      });
      await this.audit.log(
        auth,
        "subscription.change",
        { type: "Subscription", id: sub.id, orgRef: id },
        { changes: { before: before && { plan: before.plan.code, status: before.status }, after: { plan: input.plan, status: sub.status, months: input.months ?? null, trialDays: input.trialDays ?? null } }, reason: input.reason },
        tx,
      );
      return sub;
    });
  }

  async setMemberRole(auth: AuthContext, membershipId: string, roleId: string) {
    const m = await this.prisma.membership.findFirst({ where: { id: membershipId, deletedAt: null }, include: { role: true } });
    if (!m) throw notFound("Сотрудник");
    if (m.isOwner) throw new AppError("owner_role_locked", "Роль владельца не меняется: у компании всегда должен быть владелец.");
    const role = await this.prisma.role.findFirst({ where: { id: roleId, organizationId: m.organizationId, deletedAt: null } });
    if (!role) throw notFound("Роль");
    if (role.name === SYSTEM_ROLES[0].name && role.isSystem) throw new AppError("owner_role_locked", "Роль «Владелец» назначить нельзя — владелец у компании один.");
    if (role.id === m.roleId) return m;
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.membership.update({ where: { id: membershipId }, data: { roleId }, include: { role: { select: { id: true, name: true } } } });
      await this.audit.log(auth, "membership.role.change", { type: "Membership", id: membershipId, orgRef: m.organizationId }, { changes: { before: { role: m.role.name }, after: { role: role.name } } }, tx);
      return updated;
    });
  }

  /** Годовая выручка платформы по активным оплаченным подпискам (пробные не считаются). */
  async arr(): Promise<{ arr: number; mrr: number; paying: number }> {
    const subs = await this.prisma.subscription.findMany({
      where: { status: "ACTIVE", organization: { deletedAt: null, status: { not: "BLOCKED" } }, OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gt: new Date() } }] },
      select: { plan: { select: { code: true } } },
    });
    const mrr = subs.reduce((s, x) => s + (PLANS.find((p) => p.code === x.plan.code)?.priceMonthly ?? 0), 0);
    return { mrr, arr: mrr * 12, paying: subs.filter((s) => s.plan.code !== "FREE").length };
  }
}
