import { HttpStatus, Injectable, Optional } from "@nestjs/common";
import { WebhooksService } from "../integrations/webhooks.service";
import { Prisma } from "@prisma/client";
import type { BonusAdjustInput, BonusSettingsInput, CustomerInput, CustomerListInput, UpdateCustomerInput } from "@kassa/shared";
import { can, type OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

const LIST_SELECT = {
  id: true,
  type: true,
  fullName: true,
  phone: true,
  email: true,
  cardNumber: true,
  discountBp: true,
  bonusBalance: true,
  totalSpent: true,
  purchasesCount: true,
  lastPurchaseAt: true,
} satisfies Prisma.CustomerSelect;

type ListRow = Prisma.CustomerGetPayload<{ select: typeof LIST_SELECT }>;
const row = (c: ListRow) => ({ ...c, bonusBalance: n(c.bonusBalance), totalSpent: n(c.totalSpent) });

// клиенты и бонусы. начисление/списание в чеках это PosService, тут справочник, история и ручные правки
@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly hooks?: WebhooksService,
  ) {}

  async list(auth: OrgContext, q: CustomerListInput) {
    const text = q.q?.trim();
    const digits = text?.replace(/\D/g, "") ?? "";
    const where: Prisma.CustomerWhereInput = {
      organizationId: auth.orgId,
      deletedAt: null,
      ...(text
        ? {
            OR: [
              { fullName: { contains: text, mode: "insensitive" } },
              { cardNumber: { equals: text, mode: "insensitive" } },
              { email: { contains: text, mode: "insensitive" } },
              // телефон ищем по последним цифрам, тогда "7071234567", "8 707 123 45 67" и "+7707..." найдут одного
              ...(digits.length >= 4 ? [{ phone: { contains: digits.length >= 10 ? digits.slice(-10) : digits } }] : []),
            ],
          }
        : {}),
    };
    const orderBy: Prisma.CustomerOrderByWithRelationInput[] =
      q.sort === "spent" ? [{ totalSpent: "desc" }] : q.sort === "name" ? [{ fullName: "asc" }] : q.sort === "bonus" ? [{ bonusBalance: "desc" }] : [{ lastPurchaseAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }];
    const [total, rows, settings] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({ where, orderBy, skip: (q.page - 1) * q.limit, take: q.limit, select: LIST_SELECT }),
      this.settings(auth),
    ]);
    return { total, items: rows.map(row), bonus: settings };
  }

  async get(auth: OrgContext, id: string) {
    const c = await this.prisma.customer.findFirst({
      where: { id, organizationId: auth.orgId, deletedAt: null },
      select: { ...LIST_SELECT, bin: true, birthday: true, marketingConsent: true, note: true, createdAt: true },
    });
    if (!c) throw notFound("Клиент");
    const [sales, bonuses] = await Promise.all([
      this.prisma.sale.findMany({
        where: { customerId: id, organizationId: auth.orgId, status: "COMPLETED", ...(can(auth, "pos.sale.view_all") ? {} : { cashierId: auth.membershipId }) },
        orderBy: { completedAt: "desc" },
        take: 20,
        select: { id: true, number: true, type: true, total: true, bonusSpent: true, bonusEarned: true, completedAt: true },
      }),
      this.prisma.bonusTransaction.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, type: true, amount: true, comment: true, createdAt: true, sale: { select: { number: true } } } }),
    ]);
    return {
      ...row(c),
      bin: c.bin,
      birthday: c.birthday ? c.birthday.toISOString().slice(0, 10) : null,
      marketingConsent: c.marketingConsent,
      note: c.note,
      createdAt: c.createdAt,
      sales: sales.map((s) => ({ ...s, total: n(s.total), bonusSpent: n(s.bonusSpent), bonusEarned: n(s.bonusEarned) })),
      bonuses: bonuses.map((b) => ({ id: b.id, type: b.type, amount: n(b.amount), comment: b.comment, at: b.createdAt, sale: b.sale?.number ?? null })),
    };
  }

  private data(input: UpdateCustomerInput) {
    const { birthday, ...rest } = input;
    return { ...rest, ...(birthday !== undefined ? { birthday: birthday ? new Date(birthday) : null } : {}) };
  }

  // телефон и карта уникальные в компании, отдаём нормальную ошибку а не "запись уже существует"
  private async checkUnique(auth: OrgContext, input: UpdateCustomerInput, exceptId?: string) {
    const not = exceptId ? { id: { not: exceptId } } : {};
    if (input.phone) {
      const dup = await this.prisma.customer.findFirst({ where: { organizationId: auth.orgId, phone: input.phone, ...not }, select: { fullName: true, deletedAt: true } });
      if (dup && !dup.deletedAt) throw new AppError("phone_taken", `Телефон уже у клиента «${dup.fullName}»`, HttpStatus.CONFLICT, { fields: { phone: "Этот телефон уже у другого клиента" } });
    }
    if (input.cardNumber) {
      const dup = await this.prisma.customer.findFirst({ where: { organizationId: auth.orgId, cardNumber: input.cardNumber, ...not }, select: { fullName: true, deletedAt: true } });
      if (dup && !dup.deletedAt) throw new AppError("card_taken", `Карта уже у клиента «${dup.fullName}»`, HttpStatus.CONFLICT, { fields: { cardNumber: "Эта карта уже у другого клиента" } });
    }
  }

  async create(auth: OrgContext, input: CustomerInput) {
    await this.checkUnique(auth, input);
    const c = await this.prisma.customer.create({ data: { organizationId: auth.orgId, ...this.data(input), fullName: input.fullName } });
    await this.audit.log(auth, "customer.create", { type: "Customer", id: c.id }, { fullName: c.fullName, phone: c.phone });
    await this.hooks?.emit(auth.orgId, "customer.created", { id: c.id, fullName: c.fullName, phone: c.phone }).catch(() => undefined);
    return this.get(auth, c.id);
  }

  async update(auth: OrgContext, id: string, input: UpdateCustomerInput) {
    const before = await this.prisma.customer.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null }, select: { fullName: true, phone: true, discountBp: true, cardNumber: true } });
    if (!before) throw notFound("Клиент");
    await this.checkUnique(auth, input, id);
    await this.prisma.customer.update({ where: { id }, data: this.data(input) });
    const changed = (["fullName", "phone", "discountBp", "cardNumber"] as const).filter((k) => input[k] !== undefined && input[k] !== before[k]);
    if (changed.length) await this.audit.log(auth, "customer.update", { type: "Customer", id }, { before: Object.fromEntries(changed.map((k) => [k, before[k]])), after: Object.fromEntries(changed.map((k) => [k, input[k]])) });
    return this.get(auth, id);
  }

  // удаление мягкое: телефон и карта освобождаются, продажи остаются
  async remove(auth: OrgContext, id: string) {
    const c = await this.prisma.customer.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null }, select: { fullName: true } });
    if (!c) throw notFound("Клиент");
    await this.prisma.customer.update({ where: { id }, data: { deletedAt: new Date(), phone: null, cardNumber: null } });
    await this.audit.log(auth, "customer.delete", { type: "Customer", id }, { fullName: c.fullName });
  }

  // ручное начисление/списание бонусов (подарок, исправить ошибку). в минус нельзя
  async adjust(auth: OrgContext, id: string, input: BonusAdjustInput) {
    await this.prisma.$transaction(async (tx) => {
      const c = await tx.customer.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null }, select: { id: true } });
      if (!c) throw notFound("Клиент");
      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${id}::uuid FOR UPDATE`;
      const { bonusBalance } = await tx.customer.findUniqueOrThrow({ where: { id }, select: { bonusBalance: true } });
      if (n(bonusBalance) + input.amount < 0) throw new AppError("bonus_negative", `На счёте ${n(bonusBalance) / 100} бонусов — столько списать нельзя.`, HttpStatus.UNPROCESSABLE_ENTITY, { fields: { amount: "Больше, чем на счёте" } });
      await tx.customer.update({ where: { id }, data: { bonusBalance: { increment: BigInt(input.amount) } } });
      await tx.bonusTransaction.create({ data: { organizationId: auth.orgId, customerId: id, type: "ADJUST", amount: BigInt(input.amount), comment: input.comment } });
      await this.audit.log(auth, "customer.bonus_adjust", { type: "Customer", id }, { amount: input.amount, comment: input.comment }, tx);
    });
    return this.get(auth, id);
  }

  async settings(auth: OrgContext) {
    return this.prisma.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { bonusEarnBp: true, bonusMaxSpendBp: true } });
  }

  async updateSettings(auth: OrgContext, input: BonusSettingsInput) {
    const before = await this.settings(auth);
    await this.prisma.organization.update({ where: { id: auth.orgId }, data: input });
    await this.audit.log(auth, "organization.bonus_settings", { type: "Organization", id: auth.orgId }, { before, after: input });
    return this.settings(auth);
  }
}
