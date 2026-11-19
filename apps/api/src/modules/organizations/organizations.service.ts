import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { SYSTEM_ROLES, type CreateOrganizationInput, type UpdateOrganizationInput } from "@kassa/shared";
import type { AuthContext, OrgContext } from "../../common/auth-context";
import { AuditService, diff } from "../../common/audit.service";
import { notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";

const UNITS = [
  { name: "Штука", shortName: "шт", code: "796", isFractional: false },
  { name: "Килограмм", shortName: "кг", code: "166", isFractional: true },
  { name: "Литр", shortName: "л", code: "112", isFractional: true },
  { name: "Метр", shortName: "м", code: "006", isFractional: true },
  { name: "Упаковка", shortName: "упак", code: "778", isFractional: false },
  { name: "Услуга", shortName: "усл", code: "876", isFractional: false },
];

const MONEY_CATEGORIES = [
  { name: "Продажи", direction: "INCOME", activity: "OPERATING" },
  { name: "Оплата заказов", direction: "INCOME", activity: "OPERATING" },
  { name: "Прочие поступления", direction: "INCOME", activity: "OPERATING" },
  { name: "Закупка товара", direction: "EXPENSE", activity: "OPERATING" },
  { name: "Зарплата", direction: "EXPENSE", activity: "OPERATING" },
  { name: "Аренда", direction: "EXPENSE", activity: "OPERATING" },
  { name: "Налоги", direction: "EXPENSE", activity: "OPERATING" },
  { name: "Возвраты покупателям", direction: "EXPENSE", activity: "OPERATING" },
  { name: "Оборудование", direction: "EXPENSE", activity: "INVESTING" },
  { name: "Кредиты и займы", direction: "EXPENSE", activity: "FINANCING" },
] as const;

export type OrganizationDetails = Pick<Prisma.OrganizationUncheckedCreateInput, "name"> &
  Partial<Pick<Prisma.OrganizationUncheckedCreateInput, "legalName" | "legalForm" | "bin" | "address" | "phone" | "email" | "taxRegime" | "okedCode" | "isVatPayer" | "vatRateBp" | "vatSeries" | "vatNumber" | "defaultLocale">>;

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly plans: PlanLimitsService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Создаёт компанию со всем, что нужно для первого чека: роли, владелец,
   * филиал, склад, счета, касса, единицы измерения, статьи денег, пробный период.
   */
  async create(auth: AuthContext, input: CreateOrganizationInput) {
    return this.prisma.$transaction(async (tx) => {
      if (input.fullName) await tx.user.update({ where: { id: auth.userId }, data: { fullName: input.fullName } });
      return this.createInTx(tx, auth, { name: input.name });
    });
  }

  /** Создание компании внутри чужой транзакции — например, вместе с пользователем при регистрации. */
  async createInTx(tx: Prisma.TransactionClient, auth: Pick<AuthContext, "userId" | "ip" | "userAgent">, details: OrganizationDetails) {
    const trialPlan = await tx.plan.findUniqueOrThrow({ where: { code: "UNLIMITED" } });
    const settings = await this.settings.get();
    const org = await tx.organization.create({
      data: { ...details, legalForm: details.legalForm ?? "IP", status: settings.moderateNewOrganizations ? "PENDING" : "ACTIVE", statusChangedAt: new Date() },
    });
    const organizationId = org.id;

    await tx.subscription.create({ data: { organizationId, planId: trialPlan.id, status: "TRIAL", trialEndsAt: new Date(Date.now() + settings.trialDays * 86_400_000) } });

    await tx.role.createMany({ data: SYSTEM_ROLES.map((r) => ({ organizationId, name: r.name, isSystem: true, permissions: r.permissions })) });
    const ownerRole = await tx.role.findFirstOrThrow({ where: { organizationId, name: SYSTEM_ROLES[0].name } });
    const membership = await tx.membership.create({
      data: { organizationId, userId: auth.userId, roleId: ownerRole.id, isOwner: true, allBranches: true, status: "ACTIVE", position: "Владелец", hiredAt: new Date() },
    });

    const branch = await tx.branch.create({ data: { organizationId, name: "Основной" } });
    const warehouse = await tx.warehouse.create({ data: { organizationId, branchId: branch.id, name: "Основной склад" } });
    const cash = await tx.moneyAccount.create({ data: { organizationId, branchId: branch.id, name: "Касса", type: "CASH" } });
    await tx.moneyAccount.createMany({
      data: [
        { organizationId, name: "Расчётный счёт", type: "BANK" },
        { organizationId, name: "Kaspi", type: "EWALLET" },
      ],
    });
    await tx.cashRegister.create({ data: { organizationId, branchId: branch.id, warehouseId: warehouse.id, moneyAccountId: cash.id, name: "Касса 1", ofdProvider: "MOCK" } });
    await tx.unit.createMany({ data: UNITS.map((u) => ({ organizationId, ...u })) });
    await tx.moneyCategory.createMany({ data: MONEY_CATEGORIES.map((c) => ({ organizationId, isSystem: true, ...c })) });

    await this.audit.log({ orgId: organizationId, membershipId: membership.id, ip: auth.ip, userAgent: auth.userAgent }, "organization.create", { type: "Organization", id: organizationId }, { name: org.name }, tx);
    return org;
  }

  async get(auth: OrgContext) {
    const org = await this.prisma.organization.findFirst({ where: { id: auth.orgId, deletedAt: null } });
    if (!org) throw notFound("Компания");
    return org;
  }

  async update(auth: OrgContext, input: UpdateOrganizationInput) {
    const before = await this.get(auth);
    const changes = diff(before, input);
    if (!changes) return before;
    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.update({ where: { id: auth.orgId }, data: input });
      await this.audit.log(auth, "organization.update", { type: "Organization", id: auth.orgId }, changes, tx);
      return org;
    });
  }
}
