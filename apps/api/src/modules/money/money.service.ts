import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { MoneyListInput, MoneyOperationInput } from "@kassa/shared";
import { PrismaService } from "../../infra/prisma.service";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import type { OrgContext } from "../../common/auth-context";
import type { MoneyAccountDto, MoneyCategoryDto } from "../../common/dto";

@Injectable()
export class MoneyService {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService) {}
  private scope(auth: OrgContext): Prisma.MoneyAccountWhereInput {
    return { organizationId: auth.orgId, deletedAt: null, ...(!auth.allBranches ? { branchId: { in: auth.branchIds } } : {}) };
  }
  async accounts(auth: OrgContext) {
    const rows = await this.db.moneyAccount.findMany({ where: this.scope(auth), orderBy: { createdAt: "asc" } });
    return rows.map(r => ({ ...r, balance: Number(r.balance) }));
  }
  categories(auth: OrgContext) { return this.db.moneyCategory.findMany({ where: { organizationId: auth.orgId, deletedAt: null }, orderBy: { name: "asc" } }); }
  async createAccount(auth: OrgContext, input: MoneyAccountDto) {
    if ((!auth.allBranches && !input.branchId) || (input.branchId && !await this.db.branch.findFirst({ where: { id: input.branchId, organizationId: auth.orgId, deletedAt: null, ...(!auth.allBranches ? { id: { in: auth.branchIds.filter(id => id === input.branchId) } } : {}) } }))) throw notFound("Филиал");
    return this.db.$transaction(async tx => {
      const row = await tx.moneyAccount.create({ data: { ...input, organizationId: auth.orgId } });
      await this.audit.log(auth, "money.account.create", { type: "MoneyAccount", id: row.id }, { name: row.name }, tx);
      return { ...row, balance: Number(row.balance) };
    });
  }
  async createCategory(auth: OrgContext, input: MoneyCategoryDto) {
    return this.db.$transaction(async tx => {
      const row = await tx.moneyCategory.create({ data: { ...input, organizationId: auth.orgId } });
      await this.audit.log(auth, "money.category.create", { type: "MoneyCategory", id: row.id }, { name: row.name }, tx);
      return row;
    });
  }
  private async where(auth: OrgContext, q: MoneyListInput): Promise<Prisma.MoneyTransactionWhereInput> {
    const accounts = await this.accounts(auth);
    const ids = accounts.map(a => a.id);
    if (q.accountId && !ids.includes(q.accountId)) throw notFound("Счёт");
    if (q.categoryId && !await this.db.moneyCategory.findFirst({ where: { id: q.categoryId, organizationId: auth.orgId, deletedAt: null } })) throw notFound("Статья");
    const selected = q.accountId ? [q.accountId] : ids;
    return { organizationId: auth.orgId, deletedAt: null, OR: [{ accountId: { in: selected } }, { toAccountId: { in: selected } }],
      ...(q.type ? { type: q.type } : {}), ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      occurredAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } };
  }
  async list(auth: OrgContext, q: MoneyListInput) {
    const where = await this.where(auth, q);
    const [total, items] = await this.db.$transaction([
      this.db.moneyTransaction.count({ where }),
      this.db.moneyTransaction.findMany({ where, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], skip: (q.page - 1) * q.limit, take: q.limit,
        include: { account: { select: { name: true } }, toAccount: { select: { name: true } }, category: { select: { name: true } } } }),
    ]);
    return { total, items: items.map(r => ({ ...r, amount: Number(r.amount) })) };
  }
  async cashflow(auth: OrgContext, q: MoneyListInput) {
    const where = await this.where(auth, q);
    const org = await this.db.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { timezone: true } });
    const rows = await this.db.moneyTransaction.findMany({ where: { AND: [where, { type: { not: "TRANSFER" } }] }, select: { amount: true, type: true, occurredAt: true, category: { select: { activity: true } } } });
    const months = new Map<string, { month: string; income: number; expense: number; net: number }>();
    const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: org.timezone, year: "numeric", month: "2-digit" });
    for (const row of rows) {
      const p = fmt.formatToParts(row.occurredAt); const month = `${p.find(p => p.type === "year")!.value}-${p.find(p => p.type === "month")!.value}`;
      const item = months.get(month) ?? { month, income: 0, expense: 0, net: 0 };
      if (row.type === "INCOME") item.income += Number(row.amount); else item.expense += Number(row.amount);
      item.net = item.income - item.expense; months.set(month, item);
    }
    return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
  }
  async post(auth: OrgContext, input: MoneyOperationInput) {
    return this.db.$transaction(async tx => {
      // Serialize repeated requests with the same id, including conflicting payloads.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.id}, 0))::text`;
      const existing = await tx.moneyTransaction.findUnique({ where: { id: input.id } });
      const ids = [input.accountId, ...(input.type === "TRANSFER" ? [input.toAccountId!] : [])].sort();
      const accounts = await tx.moneyAccount.findMany({ where: { ...this.scope(auth), id: { in: ids } } });
      if (accounts.length !== ids.length) throw notFound("Счёт");
      if (existing) {
        if (existing.organizationId !== auth.orgId || existing.sourceType !== "manual" || existing.type !== input.type || existing.accountId !== input.accountId || existing.toAccountId !== (input.type === "TRANSFER" ? input.toAccountId : null) || Number(existing.amount) !== input.amount || existing.categoryId !== (input.type === "TRANSFER" ? null : input.categoryId) || existing.occurredAt.toISOString() !== input.occurredAt || (existing.comment ?? "") !== (input.comment ?? "")) throw new AppError("operation_conflict", "Этот номер операции уже использован.", 409);
        return { ...existing, amount: Number(existing.amount) };
      }
      if (input.type !== "TRANSFER") {
        const category = await tx.moneyCategory.findFirst({ where: { id: input.categoryId, organizationId: auth.orgId, deletedAt: null, direction: input.type } });
        if (!category) throw notFound("Статья нужного направления");
      }
      await tx.$queryRaw`SELECT id FROM "MoneyAccount" WHERE id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
      const source = await tx.moneyAccount.findUniqueOrThrow({ where: { id: input.accountId } });
      if (input.type !== "INCOME" && source.balance < BigInt(input.amount)) throw new AppError("insufficient_funds", "На счёте недостаточно денег.", 409);
      await tx.moneyAccount.update({ where: { id: input.accountId }, data: { balance: { increment: BigInt(input.type === "INCOME" ? input.amount : -input.amount) } } });
      if (input.type === "TRANSFER") await tx.moneyAccount.update({ where: { id: input.toAccountId! }, data: { balance: { increment: BigInt(input.amount) } } });
      const row = await tx.moneyTransaction.create({ data: { id: input.id, organizationId: auth.orgId, type: input.type, accountId: input.accountId, toAccountId: input.type === "TRANSFER" ? input.toAccountId : null, categoryId: input.type === "TRANSFER" ? null : input.categoryId, amount: BigInt(input.amount), occurredAt: new Date(input.occurredAt), comment: input.comment, sourceType: "manual", createdById: auth.membershipId } });
      await this.audit.log(auth, "money.post", { type: "MoneyTransaction", id: row.id }, { type: row.type, amount: input.amount }, tx);
      return { ...row, amount: Number(row.amount) };
    });
  }
}
