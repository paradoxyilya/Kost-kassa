import { HttpStatus, Injectable, OnModuleInit } from "@nestjs/common";
import { PLANS, TRIAL_DAYS, type Feature, type PlanDefinition } from "@kassa/shared";
import { PrismaService } from "../infra/prisma.service";
import { AppError } from "./errors";

type Resource = "employees" | "registers" | "branches";

const LIMIT_TEXT: Record<Resource, (n: number, plan: string) => string> = {
  employees: (n, p) => `На тарифе «${p}» можно добавить до ${n} сотрудников. Перейдите на тариф выше, чтобы пригласить ещё.`,
  registers: (n, p) => `На тарифе «${p}» доступно до ${n} касс. Перейдите на тариф выше, чтобы добавить ещё.`,
  branches: (n, p) => `На тарифе «${p}» доступно филиалов: ${n}. Перейдите на тариф выше, чтобы открыть ещё.`,
};

/** Тарифы и их лимиты. Проверяются только здесь, на сервере. */
@Injectable()
export class PlanLimitsService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) {}

  /** Справочник тарифов в базе всегда соответствует определениям из @kassa/shared. */
  async onModuleInit() {
    for (const [i, p] of PLANS.entries()) {
      const data = { name: p.name, priceMonthly: BigInt(p.priceMonthly), maxEmployees: p.maxEmployees, maxRegisters: p.maxRegisters, maxBranches: p.maxBranches, features: Object.fromEntries(p.features.map((f) => [f, true])), sortOrder: i };
      await this.prisma.plan.upsert({ where: { code: p.code }, create: { code: p.code, ...data }, update: data });
    }
  }

  trialEndsAt(from = new Date()): Date {
    return new Date(from.getTime() + TRIAL_DAYS * 86_400_000);
  }

  /** Действующий тариф: после окончания пробного периода или подписки — бесплатный. */
  async effective(orgId: string): Promise<{ plan: PlanDefinition; status: string; trialEndsAt: Date | null; trialDaysLeft: number | null }> {
    const sub = await this.prisma.subscription.findUnique({ where: { organizationId: orgId }, include: { plan: true } });
    const free = PLANS[0];
    if (!sub) return { plan: free, status: "ACTIVE", trialEndsAt: null, trialDaysLeft: null };
    const now = Date.now();
    if (sub.status === "TRIAL") {
      const left = sub.trialEndsAt ? Math.ceil((sub.trialEndsAt.getTime() - now) / 86_400_000) : 0;
      if (left > 0) return { plan: PLANS.find((p) => p.code === sub.plan.code) ?? free, status: "TRIAL", trialEndsAt: sub.trialEndsAt, trialDaysLeft: left };
      return { plan: free, status: "TRIAL_ENDED", trialEndsAt: sub.trialEndsAt, trialDaysLeft: 0 };
    }
    const active = sub.status === "ACTIVE" && (!sub.currentPeriodEnd || sub.currentPeriodEnd.getTime() > now);
    return { plan: active ? (PLANS.find((p) => p.code === sub.plan.code) ?? free) : free, status: active ? "ACTIVE" : sub.status, trialEndsAt: null, trialDaysLeft: null };
  }

  async usage(orgId: string): Promise<Record<Resource, number>> {
    const [employees, registers, branches] = await Promise.all([
      this.prisma.membership.count({ where: { organizationId: orgId, deletedAt: null } }),
      this.prisma.cashRegister.count({ where: { organizationId: orgId, deletedAt: null } }),
      this.prisma.branch.count({ where: { organizationId: orgId, deletedAt: null } }),
    ]);
    return { employees, registers, branches };
  }

  async assertCanAdd(orgId: string, resource: Resource): Promise<void> {
    const [{ plan }, usage] = await Promise.all([this.effective(orgId), this.usage(orgId)]);
    const max = { employees: plan.maxEmployees, registers: plan.maxRegisters, branches: plan.maxBranches }[resource];
    if (max !== null && usage[resource] >= max) {
      throw new AppError("plan_limit", LIMIT_TEXT[resource](max, plan.name), HttpStatus.PAYMENT_REQUIRED, { resource, limit: max, plan: plan.code });
    }
  }

  async assertFeature(orgId: string, feature: Feature): Promise<void> {
    const { plan } = await this.effective(orgId);
    if (!plan.features.includes(feature)) {
      throw new AppError("plan_feature", `Этот раздел недоступен на тарифе «${plan.name}».`, HttpStatus.PAYMENT_REQUIRED, { feature, plan: plan.code });
    }
  }
}
