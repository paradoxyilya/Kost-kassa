import { HttpStatus, Injectable, Optional } from "@nestjs/common";
import { WebhooksService } from "../integrations/webhooks.service";
import { Prisma } from "@prisma/client";
import { bonusToEarn, maxBonusSpend, POS_FREE_DISCOUNT_PCT, type CashOperationInput, type CloseShiftInput, type CreateSaleInput, type OpenShiftInput, type PosPaymentMethod, type RefundInput, type SalesListInput, type ShiftTotals } from "@kassa/shared";
import { periodRange, tzOffsetMinutes } from "../reports/reports.service";
import { can, type OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, forbidden, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { OfdService } from "./ofd.service";
import { MailService } from "../../infra/mail/mail.service";

type Tx = Prisma.TransactionClient;

const METHODS: PosPaymentMethod[] = ["CASH", "CARD", "KASPI_QR"];
const n = (v: bigint | number | Prisma.Decimal | null | undefined) => Number(v ?? 0);

// следующий номер из счётчика, атомарно
export async function nextNumber(tx: Tx, organizationId: string, key: string): Promise<number> {
  const [row] = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "NumberSequence" ("organizationId", "key", "value") VALUES (${organizationId}::uuid, ${key}, 1)
    ON CONFLICT ("organizationId", "key") DO UPDATE SET "value" = "NumberSequence"."value" + 1
    RETURNING "value"`;
  return row!.value;
}

// НДС строки: только если компания плательщик, у товара может быть своя ставка или без НДС
function vatRate(org: { isVatPayer: boolean; vatRateBp: number }, product: { vatMode: string; vatRateBp: number | null }): number {
  if (!org.isVatPayer || product.vatMode === "EXEMPT") return 0;
  return product.vatMode === "CUSTOM" ? (product.vatRateBp ?? org.vatRateBp) : org.vatRateBp;
}

const vatIncluded = (amount: number, rateBp: number) => (rateBp ? Math.round((amount * rateBp) / (10_000 + rateBp)) : 0);

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ofd: OfdService,
    private readonly mail: MailService,
    @Optional() private readonly hooks?: WebhooksService,
  ) {}

  // вебхуки после продажи/возврата. если вебхук не встал в очередь - продажу это не ломает
  private async notify(orgId: string, event: "sale.completed" | "sale.refunded", view: { id: string; items?: { variantId?: string | null }[] }) {
    if (!this.hooks) return;
    await this.hooks.emit(orgId, event, view);
    if (event !== "sale.completed") return;
    // мало товара: остаток по всем складам опустился ниже минимума
    const ids = [...new Set((view.items ?? []).map((i) => i.variantId).filter(Boolean))] as string[];
    if (!ids.length) return;
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: ids }, organizationId: orgId, minStock: { not: null } }, select: { id: true, sku: true, minStock: true, product: { select: { name: true } }, balances: { select: { quantity: true } } } });
    for (const v of variants) {
      const stock = v.balances.reduce((s, b) => s + Number(b.quantity), 0);
      if (stock < Number(v.minStock)) await this.hooks.emit(orgId, "stock.low", { productId: v.id, name: v.product.name, sku: v.sku, stock, minStock: Number(v.minStock) });
    }
  }

  private branchFilter(auth: OrgContext) {
    return auth.allBranches ? {} : { branchId: { in: auth.branchIds } };
  }

  // касса компании, к которой у сотрудника есть доступ
  private async register(auth: OrgContext, registerId: string, db: Tx | PrismaService = this.prisma) {
    const reg = await db.cashRegister.findFirst({ where: { id: registerId, organizationId: auth.orgId, deletedAt: null, isActive: true, ...this.branchFilter(auth) } });
    if (!reg) throw notFound("Касса");
    return reg;
  }

  // ---------- кассы и смены ----------

  // кассы сотрудника + открытая смена и её итоги
  async registers(auth: OrgContext) {
    const regs = await this.prisma.cashRegister.findMany({
      where: { organizationId: auth.orgId, deletedAt: null, isActive: true, ...this.branchFilter(auth) },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, ofdProvider: true, branch: { select: { id: true, name: true } }, shifts: { where: { status: "OPEN" }, take: 1, select: { id: true } } },
    });
    return Promise.all(regs.map(async ({ shifts, ...r }) => ({ ...r, shift: shifts[0] ? await this.shiftView(auth, shifts[0].id) : null })));
  }

  async shiftView(auth: OrgContext, shiftId: string) {
    const s = await this.prisma.shift.findFirst({
      where: { id: shiftId, organizationId: auth.orgId },
      select: { id: true, number: true, status: true, openedAt: true, closedAt: true, registerId: true, openingCash: true, actualCash: true, expectedCash: true, totals: true, openedBy: { select: { user: { select: { fullName: true, email: true } } } } },
    });
    if (!s) throw notFound("Смена");
    const totals = s.status === "OPEN" ? await this.totals(this.prisma, s.id, n(s.openingCash)) : (s.totals as unknown as ShiftTotals);
    return {
      id: s.id,
      number: s.number,
      status: s.status,
      registerId: s.registerId,
      openedAt: s.openedAt,
      closedAt: s.closedAt,
      openedBy: s.openedBy.user.fullName || s.openedBy.user.email,
      actualCash: s.actualCash == null ? null : n(s.actualCash),
      totals,
    };
  }

  // X-отчёт
  private async totals(db: Tx | PrismaService, shiftId: string, openingCash: number): Promise<ShiftTotals> {
    const [sales, refunds, payments, refundPayments, ops] = await Promise.all([
      db.sale.aggregate({ where: { shiftId, status: "COMPLETED", type: "SALE" }, _count: true, _sum: { total: true, vatTotal: true, discountTotal: true, changeAmount: true } }),
      db.sale.aggregate({ where: { shiftId, status: "COMPLETED", type: "REFUND" }, _count: true, _sum: { total: true, vatTotal: true } }),
      db.payment.groupBy({ by: ["method"], where: { sale: { shiftId, status: "COMPLETED", type: "SALE" } }, _sum: { amount: true } }),
      db.payment.groupBy({ by: ["method"], where: { sale: { shiftId, status: "COMPLETED", type: "REFUND" } }, _sum: { amount: true } }),
      db.cashOperation.groupBy({ by: ["type"], where: { shiftId }, _sum: { amount: true } }),
    ]);
    const perMethod = (rows: typeof payments) => Object.fromEntries(METHODS.map((m) => [m, n(rows.find((p) => p.method === m)?._sum.amount)])) as Record<PosPaymentMethod, number>;
    const byMethod = perMethod(payments);
    const refundByMethod = perMethod(refundPayments);
    const cashIn = n(ops.find((o) => o.type === "CASH_IN")?._sum.amount);
    const cashOut = n(ops.find((o) => o.type === "CASH_OUT")?._sum.amount);
    const gross = n(sales._sum.total);
    const refundTotal = n(refunds._sum.total);
    return {
      receipts: sales._count,
      revenue: gross - refundTotal,
      sales: gross,
      refunds: refunds._count,
      refundTotal,
      refundByMethod,
      vat: n(sales._sum.vatTotal) - n(refunds._sum.vatTotal),
      discount: n(sales._sum.discountTotal),
      change: n(sales._sum.changeAmount),
      byMethod,
      cashIn,
      cashOut,
      openingCash,
      expectedCash: openingCash + byMethod.CASH - refundByMethod.CASH + cashIn - cashOut,
    };
  }

  async openShift(auth: OrgContext, input: OpenShiftInput) {
    const shiftId = await this.prisma.$transaction(async (tx) => {
      const reg = await this.register(auth, input.registerId, tx);
      // лочим кассу, чтобы два одновременных открытия не сделали две смены
      await tx.$queryRaw`SELECT id FROM "CashRegister" WHERE id = ${reg.id}::uuid FOR UPDATE`;
      const open = await tx.shift.findFirst({ where: { registerId: reg.id, status: "OPEN" }, select: { id: true } });
      if (open) throw new AppError("shift_already_open", "Смена на этой кассе уже открыта.", HttpStatus.CONFLICT, { shiftId: open.id });
      const number = await nextNumber(tx, auth.orgId, `shift:${reg.id}`);
      const shift = await tx.shift.create({ data: { organizationId: auth.orgId, registerId: reg.id, number, openedById: auth.membershipId, openingCash: BigInt(input.openingCash) } });
      await this.audit.log(auth, "shift.open", { type: "Shift", id: shift.id }, { register: reg.name, number, openingCash: input.openingCash }, tx);
      return shift.id;
    });
    return this.shiftView(auth, shiftId);
  }

  // открытая смена, если у сотрудника есть доступ
  private async openShiftFor(auth: OrgContext, shiftId: string, tx: Tx) {
    const shift = await tx.shift.findFirst({ where: { id: shiftId, organizationId: auth.orgId, register: this.branchFilter(auth) }, select: { id: true, status: true, registerId: true, number: true, openingCash: true } });
    if (!shift) throw notFound("Смена");
    // лочим смену: закрытие ждёт пока допишутся чеки и наоборот
    await tx.$queryRaw`SELECT id FROM "Shift" WHERE id = ${shift.id}::uuid FOR UPDATE`;
    const fresh = await tx.shift.findUniqueOrThrow({ where: { id: shift.id }, select: { status: true } });
    if (fresh.status !== "OPEN") throw new AppError("shift_closed", "Смена уже закрыта. Откройте новую смену.", HttpStatus.CONFLICT);
    return shift;
  }

  async closeShift(auth: OrgContext, shiftId: string, input: CloseShiftInput) {
    const result = await this.prisma.$transaction(async (tx) => {
      const shift = await this.openShiftFor(auth, shiftId, tx);
      const totals = await this.totals(tx, shift.id, n(shift.openingCash));
      const actualCash = input.actualCash ?? totals.expectedCash;
      await tx.shift.update({
        where: { id: shift.id },
        data: { status: "CLOSED", closedAt: new Date(), closedById: auth.membershipId, expectedCash: BigInt(totals.expectedCash), actualCash: BigInt(actualCash), totals: totals as unknown as Prisma.InputJsonValue },
      });
      const reg = await tx.cashRegister.findUniqueOrThrow({ where: { id: shift.registerId }, select: { ofdProvider: true } });
      const z = await tx.fiscalReceipt.create({ data: { organizationId: auth.orgId, registerId: shift.registerId, shiftId: shift.id, kind: "Z_REPORT", provider: reg.ofdProvider, requestPayload: totals as unknown as Prisma.InputJsonValue } });
      await this.audit.log(auth, "shift.close", { type: "Shift", id: shift.id }, { number: shift.number, expectedCash: totals.expectedCash, actualCash, difference: actualCash - totals.expectedCash }, tx);
      return { registerId: shift.registerId, zId: z.id };
    });
    // перед Z-отчётом досылаем всё что пробили без ОФД
    await this.ofd.resendOffline(result.registerId);
    return this.shiftView(auth, shiftId);
  }

  async cashOperation(auth: OrgContext, shiftId: string, input: CashOperationInput) {
    await this.prisma.$transaction(async (tx) => {
      const shift = await this.openShiftFor(auth, shiftId, tx);
      if (input.type === "CASH_OUT") {
        const t = await this.totals(tx, shift.id, n(shift.openingCash));
        if (input.amount > t.expectedCash) throw new AppError("not_enough_cash", `В ящике по расчёту только ${(t.expectedCash / 100).toLocaleString("ru-RU")} ₸ — изъять больше нельзя.`, HttpStatus.BAD_REQUEST, { fields: { amount: "Больше, чем наличных в ящике" } });
      }
      const reg = await tx.cashRegister.findUniqueOrThrow({ where: { id: shift.registerId }, select: { ofdProvider: true, moneyAccountId: true } });
      const op = await tx.cashOperation.create({ data: { organizationId: auth.orgId, shiftId: shift.id, type: input.type, amount: BigInt(input.amount), reason: input.reason || null, createdById: auth.membershipId } });
      await tx.fiscalReceipt.create({ data: { organizationId: auth.orgId, registerId: shift.registerId, shiftId: shift.id, cashOperationId: op.id, kind: input.type, provider: reg.ofdProvider, status: "SENT", sentAt: new Date() } });
      await tx.moneyAccount.update({ where: { id: reg.moneyAccountId }, data: { balance: { increment: BigInt(input.type === "CASH_IN" ? input.amount : -input.amount) } } });
      await tx.moneyTransaction.create({
        data: { organizationId: auth.orgId, type: input.type === "CASH_IN" ? "INCOME" : "EXPENSE", accountId: reg.moneyAccountId, amount: BigInt(input.amount), occurredAt: new Date(), comment: input.reason || (input.type === "CASH_IN" ? "Внесение в кассу" : "Изъятие из кассы"), sourceType: "cash_operation", sourceId: op.id, createdById: auth.membershipId },
      });
      await this.audit.log(auth, input.type === "CASH_IN" ? "shift.cash_in" : "shift.cash_out", { type: "Shift", id: shift.id }, { amount: input.amount, reason: input.reason ?? null }, tx);
    });
    return this.shiftView(auth, shiftId);
  }

  // ---------- чеки ----------

  async createSale(auth: OrgContext, input: CreateSaleInput, serviceOrderId?: string) {
    // тот же чек второй раз (связь отвалилась, нажали дважды) - отдаём уже пробитый
    const existing = await this.prisma.sale.findUnique({ where: { id: input.id }, select: { organizationId: true } });
    if (existing) {
      if (existing.organizationId !== auth.orgId) throw new AppError("conflict", "Чек с таким идентификатором уже существует", HttpStatus.CONFLICT);
      return this.saleView(auth, input.id);
    }
    if (input.bonusSpend > 0 && !input.customerId) throw new AppError("validation", "Бонусы списываются только у выбранного покупателя", HttpStatus.BAD_REQUEST);

    let receiptId: string;
    try {
      receiptId = await this.prisma.$transaction(
        async (tx) => {
          const reg = await this.register(auth, input.registerId, tx);
          if (serviceOrderId) await tx.$queryRaw`SELECT id FROM "ServiceOrder" WHERE id = ${serviceOrderId}::uuid AND "organizationId" = ${auth.orgId}::uuid FOR UPDATE`;
          const order = serviceOrderId ? await tx.serviceOrder.findFirst({ where: { id: serviceOrderId, organizationId: auth.orgId, deletedAt: null }, include: { items: true } }) : null;
          if (serviceOrderId && (!order || order.status !== "READY" || order.branchId !== reg.branchId || order.warehouseId !== reg.warehouseId)) throw new AppError("order_not_ready", "Заказ должен быть готов к выдаче, а касса — привязана к его складу.", 409);
          if (order) input = { ...input, items: order.items.map(i => ({ variantId: i.variantId!, quantity: Number(i.quantity) })), customerId: order.customerId, discountPct: 0, bonusSpend: 0 };
          const open = await tx.shift.findFirst({ where: { registerId: reg.id, status: "OPEN" }, select: { id: true } });
          if (!open) throw new AppError("shift_closed", "Смена закрыта. Откройте смену, чтобы продавать.", HttpStatus.CONFLICT);
          const shift = await this.openShiftFor(auth, open.id, tx);
          const org = await tx.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { isVatPayer: true, vatRateBp: true, bonusEarnBp: true, bonusMaxSpendBp: true } });

          // лочим покупателя, чтобы два чека разом не потратили одни и те же бонусы
          let customer: { id: string; bonusBalance: number; discountBp: number } | null = null;
          if (input.customerId) {
            const c = await tx.customer.findFirst({ where: { id: input.customerId, organizationId: auth.orgId, deletedAt: null }, select: { id: true } });
            if (!c) throw notFound("Покупатель");
            await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${c.id}::uuid FOR UPDATE`;
            const fresh = await tx.customer.findUniqueOrThrow({ where: { id: c.id }, select: { bonusBalance: true, discountBp: true } });
            customer = { id: c.id, bonusBalance: n(fresh.bonusBalance), discountBp: fresh.discountBp };
          }
          // персональная скидка можно всем, больше неё и больше 20% только с правом "скидка вручную"
          const freePct = Math.max(POS_FREE_DISCOUNT_PCT, (customer?.discountBp ?? 0) / 100);
          if (input.discountPct > freePct && !can(auth, "pos.discount.manual")) throw forbidden(`Скидка больше ${POS_FREE_DISCOUNT_PCT} % требует права «Давать скидку вручную».`);

          // цены, НДС и себестоимость считаем тут, от клиента берём только что в чеке
          const ids = [...new Set(input.items.map((i) => i.variantId))];
          const variants = await tx.productVariant.findMany({
            where: { id: { in: ids }, organizationId: auth.orgId, deletedAt: null, product: { deletedAt: null } },
            select: {
              id: true,
              price: true,
              purchasePrice: true,
              branchPrices: { where: { branchId: reg.branchId }, select: { price: true } },
              balances: { where: { warehouseId: reg.warehouseId }, select: { avgCost: true } },
              product: { select: { name: true, type: true, trackStock: true, vatMode: true, vatRateBp: true, unit: { select: { shortName: true, isFractional: true } } } },
            },
          });
          const byId = new Map(variants.map((v) => [v.id, v]));
          const missing = ids.find((id) => !byId.has(id));
          if (missing) throw new AppError("product_not_found", "Товар из чека не найден — возможно, его удалили. Обновите кассу.", HttpStatus.UNPROCESSABLE_ENTITY);

          const lines = input.items.map((it, position) => {
            const v = byId.get(it.variantId)!;
            if (!v.product.unit.isFractional && !Number.isInteger(it.quantity)) throw new AppError("validation", `«${v.product.name}» продаётся только целыми ${v.product.unit.shortName}`, HttpStatus.BAD_REQUEST);
            const price = order ? n(order.items.find(i => i.variantId === it.variantId)!.price) : n(v.branchPrices[0]?.price ?? v.price);
            const unitCost = n(v.balances[0]?.avgCost) || n(v.purchasePrice);
            return { v, position, quantity: it.quantity, price, gross: Math.round(price * it.quantity), unitCost, rate: vatRate(org, v.product) };
          });
          const subtotal = lines.reduce((s, l) => s + l.gross, 0);
          const discountTotal = Math.round((subtotal * input.discountPct) / 100);
          const total = subtotal - discountTotal;

          // скидку на чек размазываем по строкам, остаток копеек кидаем на последнюю
          let left = discountTotal;
          const items = lines.map((l, i) => {
            const d = i === lines.length - 1 ? left : subtotal ? Math.floor((l.gross * discountTotal) / subtotal) : 0;
            left -= d;
            const lineTotal = l.gross - d;
            return { ...l, discount: d, total: lineTotal, vat: vatIncluded(lineTotal, l.rate), cost: Math.round(l.unitCost * l.quantity) };
          });
          const vatTotal = items.reduce((s, i) => s + i.vat, 0);
          const costTotal = items.reduce((s, i) => s + i.cost, 0);

          // бонусы: не больше баланса и не больше разрешённой части чека, остальное деньгами
          const bonusSpend = input.bonusSpend;
          if (bonusSpend > 0) {
            const max = maxBonusSpend(total, customer!.bonusBalance, org.bonusMaxSpendBp);
            if (bonusSpend > max) throw new AppError("bonus_too_much", max > 0 ? `Списать можно не больше ${max / 100} бонусов.` : "Бонусами этот чек оплатить нельзя.", HttpStatus.UNPROCESSABLE_ENTITY, { maxBonus: max });
          }
          const prepaid = n(order?.prepaidAmount);
          if (prepaid > total) throw new AppError("prepayment_exceeds_total", "Предоплата превышает итог заказа.", 409);
          const toPay = total - bonusSpend - prepaid;
          const bonusEarned = customer ? bonusToEarn(toPay, org.bonusEarnBp) : 0;

          // оплата: если один способ - на всю сумму, если смешанная - части должны сойтись
          const pays = input.payments.length === 1 ? [{ method: input.payments[0]!.method, amount: toPay }] : input.payments;
          const paid = pays.reduce((s, p) => s + p.amount, 0);
          if (paid !== toPay) throw new AppError("payment_mismatch", `Оплата ${(paid / 100).toLocaleString("ru-RU")} ₸ не совпадает с суммой к оплате ${(toPay / 100).toLocaleString("ru-RU")} ₸. Обновите кассу — цены могли измениться.`, HttpStatus.UNPROCESSABLE_ENTITY, { total, toPay });
          const cash = pays.filter((p) => p.method === "CASH").reduce((s, p) => s + p.amount, 0);
          if (input.cashReceived != null && input.cashReceived < cash) throw new AppError("validation", "Получено наличных меньше, чем нужно оплатить наличными", HttpStatus.BAD_REQUEST, { fields: { cashReceived: "Не хватает наличных" } });
          const change = input.cashReceived != null && cash > 0 ? input.cashReceived - cash : 0;

          const number = String(await nextNumber(tx, auth.orgId, `sale:${reg.id}`)).padStart(6, "0");
          const now = new Date();
          await tx.sale.create({
            data: {
              id: input.id,
              organizationId: auth.orgId,
              branchId: reg.branchId,
              registerId: reg.id,
              shiftId: shift.id,
              warehouseId: reg.warehouseId,
              status: "COMPLETED",
              number,
              cashierId: auth.membershipId,
              subtotal: BigInt(subtotal),
              discountTotal: BigInt(discountTotal),
              total: BigInt(total),
              vatTotal: BigInt(vatTotal),
              costTotal: BigInt(costTotal),
              paidTotal: BigInt(toPay + prepaid),
              changeAmount: BigInt(change),
              customerId: customer?.id ?? null,
              serviceOrderId: order?.id,
              bonusSpent: BigInt(bonusSpend),
              bonusEarned: BigInt(bonusEarned),
              clientCreatedAt: input.clientCreatedAt ? new Date(input.clientCreatedAt) : null,
              completedAt: now,
              items: {
                create: items.map((i) => ({
                  organizationId: auth.orgId,
                  variantId: i.v.id,
                  position: i.position,
                  name: i.v.product.name,
                  unitName: i.v.product.unit.shortName,
                  quantity: new Prisma.Decimal(i.quantity),
                  price: BigInt(i.price),
                  discountAmount: BigInt(i.discount),
                  total: BigInt(i.total),
                  vatRateBp: i.rate,
                  vatAmount: BigInt(i.vat),
                  costAmount: BigInt(i.cost),
                })),
              },
            },
          });

          // деньги: наличка в кассу, карта на р/с, Kaspi
          const accounts = await tx.moneyAccount.findMany({ where: { organizationId: auth.orgId, deletedAt: null }, select: { id: true, type: true }, orderBy: { createdAt: "asc" } });
          const accountFor = (m: PosPaymentMethod) => (m === "CASH" ? reg.moneyAccountId : (accounts.find((a) => a.type === (m === "CARD" ? "BANK" : "EWALLET")) ?? accounts.find((a) => a.type === "BANK"))?.id ?? reg.moneyAccountId);
          const category = await tx.moneyCategory.findFirst({ where: { organizationId: auth.orgId, name: "Продажи", isSystem: true }, select: { id: true } });
          for (const p of pays) {
            if (p.amount === 0) continue;
            const accountId = accountFor(p.method);
            const pay = await tx.payment.create({ data: { organizationId: auth.orgId, saleId: input.id, accountId, method: p.method, amount: BigInt(p.amount) } });
            await tx.moneyAccount.update({ where: { id: accountId }, data: { balance: { increment: BigInt(p.amount) } } });
            await tx.moneyTransaction.create({ data: { organizationId: auth.orgId, type: "INCOME", accountId, categoryId: category?.id, amount: BigInt(p.amount), occurredAt: now, comment: `Чек № ${number}`, sourceType: "payment", sourceId: pay.id, createdById: auth.membershipId } });
          }

          if (order) {
            await tx.payment.updateMany({ where: { organizationId: auth.orgId, serviceOrderId: order.id, saleId: null, status: "PAID" }, data: { saleId: input.id } });
            await tx.serviceOrder.update({ where: { id: order.id }, data: { status: "ISSUED", issuedAt: now, total: BigInt(total), paidAmount: BigInt(total), costTotal: BigInt(costTotal) } });
            await tx.serviceOrderEvent.create({ data: { organizationId: auth.orgId, orderId: order.id, fromStatus: order.status, toStatus: "ISSUED", actorId: auth.membershipId, comment: `Чек № ${number}` } });
            await this.audit.log(auth, "order.issue", { type: "ServiceOrder", id: order.id }, { saleId: input.id }, tx);
          }

          // склад: списываем с остатка кассы. в минус можно (касса предупредит), приход сделают потом
          for (const i of items) {
            if (!i.v.product.trackStock || i.v.product.type !== "GOOD") continue;
            const qty = new Prisma.Decimal(i.quantity);
            await tx.stockBalance.upsert({
              where: { warehouseId_variantId: { warehouseId: reg.warehouseId, variantId: i.v.id } },
              create: { organizationId: auth.orgId, warehouseId: reg.warehouseId, variantId: i.v.id, quantity: qty.neg(), avgCost: BigInt(i.unitCost) },
              update: { quantity: { decrement: qty } },
            });
            await tx.stockMovement.create({
              data: { organizationId: auth.orgId, warehouseId: reg.warehouseId, variantId: i.v.id, type: "SALE", quantity: qty.neg(), unitCost: BigInt(i.unitCost), totalCost: BigInt(-i.cost), sourceType: "sale", sourceId: input.id, occurredAt: now, createdById: auth.membershipId },
            });
          }

          // покупатель: бонусы и статистика
          if (customer) {
            if (bonusSpend) await tx.bonusTransaction.create({ data: { organizationId: auth.orgId, customerId: customer.id, saleId: input.id, type: "SPEND", amount: BigInt(-bonusSpend), comment: `Оплата чека № ${number}` } });
            if (bonusEarned) await tx.bonusTransaction.create({ data: { organizationId: auth.orgId, customerId: customer.id, saleId: input.id, type: "EARN", amount: BigInt(bonusEarned), comment: `Начислено за чек № ${number}` } });
            await tx.customer.update({
              where: { id: customer.id },
              data: { bonusBalance: { increment: BigInt(bonusEarned - bonusSpend) }, totalSpent: { increment: BigInt(total) }, purchasesCount: { increment: 1 }, lastPurchaseAt: now },
            });
          }

          const receipt = await tx.fiscalReceipt.create({
            data: { organizationId: auth.orgId, registerId: reg.id, shiftId: shift.id, saleId: input.id, kind: "SALE", provider: reg.ofdProvider, requestPayload: { number, total, vatTotal, bonusSpend, items: items.length } },
          });
          return receipt.id;
        },
        { timeout: 20_000 },
      );
    } catch (e) {
      // два одинаковых запроса одновременно: второй упрётся в primary key, отдаём чек первого
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const again = await this.prisma.sale.findFirst({ where: { id: input.id, organizationId: auth.orgId }, select: { id: true } });
        if (again) return this.saleView(auth, input.id);
      }
      throw e;
    }

    await this.ofd.send(receiptId).catch(() => undefined); // если ОФД упал, продажа всё равно есть, документ PENDING и дошлём потом
    const view = await this.saleView(auth, input.id);
    await this.notify(auth.orgId, "sale.completed", view).catch(() => undefined);
    return view;
  }

  // какие чеки видит сотрудник: свои всегда, чужие с правом, и только своих филиалов
  private visibleSales(auth: OrgContext): Prisma.SaleWhereInput {
    return { organizationId: auth.orgId, deletedAt: null, ...this.branchFilter(auth), ...(can(auth, "pos.sale.view_all") ? {} : { cashierId: auth.membershipId }) };
  }

  async saleView(auth: OrgContext, id: string) {
    const s = await this.prisma.sale.findFirst({
      where: { id, ...this.visibleSales(auth) },
      select: {
        id: true,
        organization: { select: { name: true, legalName: true, bin: true, address: true, timezone: true } },
        number: true,
        type: true,
        status: true,
        subtotal: true,
        discountTotal: true,
        total: true,
        vatTotal: true,
        changeAmount: true,
        isOffline: true,
        comment: true,
        completedAt: true,
        bonusSpent: true,
        bonusEarned: true,
        customer: { select: { id: true, fullName: true, phone: true, bonusBalance: true } },
        register: { select: { id: true, name: true, registrationNumber: true, serialNumber: true } },
        shift: { select: { number: true } },
        cashier: { select: { user: { select: { fullName: true, email: true } } } },
        refundOf: { select: { id: true, number: true } },
        refunds: { where: { status: "COMPLETED" }, orderBy: { completedAt: "asc" }, select: { id: true, number: true, total: true, completedAt: true } },
        items: {
          orderBy: { position: "asc" },
          select: { id: true, variantId: true, name: true, unitName: true, quantity: true, price: true, discountAmount: true, total: true, vatRateBp: true, refundItems: { where: { sale: { status: "COMPLETED" } }, select: { quantity: true } } },
        },
        payments: { select: { method: true, amount: true } },
        fiscalReceipt: { select: { provider: true, status: true, fiscalSign: true, receiptNumber: true, qrUrl: true } },
      },
    });
    if (!s) throw notFound("Чек");
    return {
      id: s.id,
      organization: s.organization,
      registrationNumber: s.register.registrationNumber,
      serialNumber: s.register.serialNumber,
      number: s.number,
      type: s.type,
      status: s.status,
      subtotal: n(s.subtotal),
      discount: n(s.discountTotal),
      total: n(s.total),
      vat: n(s.vatTotal),
      change: n(s.changeAmount),
      isOffline: s.isOffline,
      comment: s.comment,
      completedAt: s.completedAt,
      bonusSpent: n(s.bonusSpent),
      bonusEarned: n(s.bonusEarned),
      customer: s.customer ? { id: s.customer.id, fullName: s.customer.fullName, phone: s.customer.phone, bonusBalance: n(s.customer.bonusBalance) } : null,
      registerId: s.register.id,
      register: s.register.name,
      shiftNumber: s.shift?.number ?? null,
      cashier: s.cashier.user.fullName || s.cashier.user.email,
      refundOf: s.refundOf,
      refunds: s.refunds.map((r) => ({ ...r, total: n(r.total) })),
      items: s.items.map(({ refundItems, ...i }) => ({
        ...i,
        quantity: n(i.quantity),
        price: n(i.price),
        discountAmount: n(i.discountAmount),
        total: n(i.total),
        refunded: refundItems.reduce((sum, r) => sum + n(r.quantity), 0),
      })),
      payments: s.payments.map((p) => ({ method: p.method, amount: n(p.amount) })),
      fiscal: s.fiscalReceipt,
    };
  }

  // чек на почту, на языке который выбрал кассир (по умолчанию язык компании)
  async emailReceipt(auth: OrgContext, id: string, email: string, locale?: "ru" | "kk" | "en") {
    const sale = await this.saleView(auth, id);
    const lang = locale ?? (await this.prisma.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { defaultLocale: true } })).defaultLocale;
    await this.mail.sendReceipt(email, { ...sale, number: sale.number ?? sale.id }, lang);
    await this.audit.log(auth, "sale.email", { type: "Sale", id }, { email });
    return { sent: true };
  }

  async sales(auth: OrgContext, q: SalesListInput) {
    let range: { from: Date; to: Date } | null = null;
    if (q.period !== "all") {
      const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: auth.orgId }, select: { timezone: true } });
      range = periodRange(q.period, tzOffsetMinutes(org.timezone));
    }
    const text = q.q?.trim();
    const where: Prisma.SaleWhereInput = {
      ...this.visibleSales(auth),
      status: "COMPLETED",
      ...(q.shiftId ? { shiftId: q.shiftId } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(range ? { completedAt: { gte: range.from, lte: range.to } } : {}),
      // цифры = номер чека ("12" = "000012"), иначе ищем по названию товара
      ...(text ? (/^\d{1,9}$/.test(text) ? { number: text.padStart(6, "0") } : { items: { some: { name: { contains: text, mode: "insensitive" as const } } } }) : {}),
    };
    const [total, rows, sums] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.findMany({
        where,
        orderBy: { completedAt: "desc" },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        select: {
          id: true,
          number: true,
          type: true,
          total: true,
          completedAt: true,
          isOffline: true,
          register: { select: { name: true } },
          cashier: { select: { user: { select: { fullName: true, email: true } } } },
          refundOf: { select: { number: true } },
          payments: { select: { method: true } },
          fiscalReceipt: { select: { status: true } },
          _count: { select: { items: true, refunds: { where: { status: "COMPLETED" } } } },
        },
      }),
      this.prisma.sale.groupBy({ by: ["type"], where, _sum: { total: true }, _count: true }),
    ]);
    const sum = (t: "SALE" | "REFUND") => sums.find((s) => s.type === t);
    return {
      total,
      page: q.page,
      limit: q.limit,
      summary: { sales: n(sum("SALE")?._sum.total), salesCount: sum("SALE")?._count ?? 0, refunds: n(sum("REFUND")?._sum.total), refundsCount: sum("REFUND")?._count ?? 0 },
      items: rows.map((r) => ({
        id: r.id,
        number: r.number,
        type: r.type,
        total: n(r.total),
        completedAt: r.completedAt,
        register: r.register.name,
        cashier: r.cashier.user.fullName || r.cashier.user.email,
        methods: [...new Set(r.payments.map((p) => p.method))],
        fiscal: r.fiscalReceipt?.status ?? null,
        positions: r._count.items,
        refundOf: r.refundOf?.number ?? null,
        hasRefunds: r._count.refunds > 0,
      })),
    };
  }

  // ---------- возвраты ----------

  // возврат по чеку, весь или частично. деньги отдаём одним способом, товар обратно на склад кассы.
  // больше чем продали (с прошлыми возвратами) вернуть нельзя, сумма строки пропорционально оплаченному со скидкой
  async refund(auth: OrgContext, saleId: string, input: RefundInput) {
    const existing = await this.prisma.sale.findUnique({ where: { id: input.id }, select: { organizationId: true } });
    if (existing) {
      if (existing.organizationId !== auth.orgId) throw new AppError("conflict", "Чек с таким идентификатором уже существует", HttpStatus.CONFLICT);
      return this.saleView(auth, input.id);
    }

    let receiptId: string;
    try {
      receiptId = await this.prisma.$transaction(
        async (tx) => {
          const reg = await this.register(auth, input.registerId, tx);
          const open = await tx.shift.findFirst({ where: { registerId: reg.id, status: "OPEN" }, select: { id: true } });
          if (!open) throw new AppError("shift_closed", "Смена закрыта. Откройте смену на кассе, чтобы оформить возврат.", HttpStatus.CONFLICT);
          const shift = await this.openShiftFor(auth, open.id, tx);

          const found = await tx.sale.findFirst({ where: { id: saleId, ...this.visibleSales(auth), type: "SALE", status: "COMPLETED" }, select: { id: true } });
          if (!found) throw notFound("Чек");
          // лочим исходный чек, чтобы два возврата разом не вернули товар дважды
          await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${found.id}::uuid FOR UPDATE`;
          const original = await tx.sale.findUniqueOrThrow({
            where: { id: found.id },
            select: {
              number: true,
              total: true,
              bonusSpent: true,
              bonusEarned: true,
              customerId: true,
              refunds: { where: { status: "COMPLETED" }, select: { bonusSpent: true, bonusEarned: true } },
              items: {
                select: {
                  id: true,
                  variantId: true,
                  name: true,
                  unitName: true,
                  quantity: true,
                  price: true,
                  total: true,
                  vatRateBp: true,
                  costAmount: true,
                  variant: { select: { product: { select: { type: true, trackStock: true, unit: { select: { isFractional: true } } } } } },
                  refundItems: { where: { sale: { status: "COMPLETED" } }, select: { quantity: true, total: true } },
                },
              },
            },
          });

          const byId = new Map(original.items.map((i) => [i.id, i]));
          const seen = new Set<string>();
          const lines = input.items.map((it, position) => {
            const item = byId.get(it.saleItemId);
            if (!item || seen.has(it.saleItemId)) throw new AppError("validation", "Позиция не из этого чека", HttpStatus.BAD_REQUEST);
            seen.add(it.saleItemId);
            if (!item.variant.product.unit.isFractional && !Number.isInteger(it.quantity)) throw new AppError("validation", `«${item.name}» возвращается только целыми ${item.unitName}`, HttpStatus.BAD_REQUEST);
            const sold = n(item.quantity);
            const already = item.refundItems.reduce((s, r) => s + n(r.quantity), 0);
            const left = Math.round((sold - already) * 1000) / 1000;
            if (it.quantity > left + 1e-9) {
              throw new AppError("refund_too_much", left > 0 ? `«${item.name}»: вернуть можно не больше ${left} ${item.unitName}` : `«${item.name}» уже полностью возвращён`, HttpStatus.UNPROCESSABLE_ENTITY);
            }
            const paid = n(item.total);
            const alreadyMoney = item.refundItems.reduce((s, r) => s + n(r.total), 0);
            // последний остаток возвращаем "под ноль", чтобы копейки от округления не терялись
            const total = Math.abs(it.quantity - left) < 1e-9 ? paid - alreadyMoney : Math.round((paid * it.quantity) / sold);
            const cost = Math.round((n(item.costAmount) * it.quantity) / sold);
            return { item, position, quantity: it.quantity, total, vat: vatIncluded(total, item.vatRateBp), cost, unitCost: sold ? Math.round(n(item.costAmount) / sold) : 0 };
          });
          const total = lines.reduce((s, l) => s + l.total, 0);
          const vatTotal = lines.reduce((s, l) => s + l.vat, 0);
          const costTotal = lines.reduce((s, l) => s + l.cost, 0);

          // бонусы: что платили бонусами - возвращаем бонусами, что начислили за чек - забираем.
          // пропорционально сумме возврата, при полном возврате ровно остаток чтобы ничего не зависло
          const lastRefund = lines.length === original.items.filter((i) => n(i.quantity) - i.refundItems.reduce((s, r) => s + n(r.quantity), 0) > 1e-9).length && lines.every((l) => Math.abs(l.quantity - (n(l.item.quantity) - l.item.refundItems.reduce((s, r) => s + n(r.quantity), 0))) < 1e-9);
          const prevBack = original.refunds.reduce((s, r) => s + n(r.bonusSpent), 0);
          const prevClaw = original.refunds.reduce((s, r) => s + n(r.bonusEarned), 0);
          const share = (v: number) => (n(original.total) ? Math.floor((v * total) / n(original.total) / 100) * 100 : 0);
          const bonusBack = lastRefund ? n(original.bonusSpent) - prevBack : Math.min(share(n(original.bonusSpent)), n(original.bonusSpent) - prevBack);
          let bonusClaw = lastRefund ? n(original.bonusEarned) - prevClaw : Math.min(share(n(original.bonusEarned)), n(original.bonusEarned) - prevClaw);
          if (original.customerId && (bonusBack || bonusClaw)) {
            await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${original.customerId}::uuid FOR UPDATE`;
            const c = await tx.customer.findUniqueOrThrow({ where: { id: original.customerId }, select: { bonusBalance: true } });
            // если начисленные бонусы уже потратил - забираем сколько есть, в минус не уводим
            bonusClaw = Math.min(bonusClaw, n(c.bonusBalance) + bonusBack);
          }
          const money = total - bonusBack;

          if (input.method === "CASH") {
            const t = await this.totals(tx, shift.id, n(shift.openingCash));
            if (money > t.expectedCash) throw new AppError("not_enough_cash", `В ящике по расчёту только ${(t.expectedCash / 100).toLocaleString("ru-RU")} ₸ — верните картой или внесите наличные.`, HttpStatus.BAD_REQUEST);
          }

          const number = String(await nextNumber(tx, auth.orgId, `sale:${reg.id}`)).padStart(6, "0");
          const now = new Date();
          await tx.sale.create({
            data: {
              id: input.id,
              organizationId: auth.orgId,
              branchId: reg.branchId,
              registerId: reg.id,
              shiftId: shift.id,
              warehouseId: reg.warehouseId,
              type: "REFUND",
              status: "COMPLETED",
              number,
              refundOfId: found.id,
              cashierId: auth.membershipId,
              subtotal: BigInt(total),
              total: BigInt(total),
              vatTotal: BigInt(vatTotal),
              costTotal: BigInt(costTotal),
              paidTotal: BigInt(money),
              // в возврате bonusSpent = бонусы которые вернули покупателю, bonusEarned = которые забрали
              bonusSpent: BigInt(bonusBack),
              bonusEarned: BigInt(bonusClaw),
              customerId: original.customerId,
              comment: input.reason || null,
              completedAt: now,
              items: {
                create: lines.map((l) => ({
                  organizationId: auth.orgId,
                  variantId: l.item.variantId,
                  refundOfItemId: l.item.id,
                  position: l.position,
                  name: l.item.name,
                  unitName: l.item.unitName,
                  quantity: new Prisma.Decimal(l.quantity),
                  price: l.item.price,
                  total: BigInt(l.total),
                  vatRateBp: l.item.vatRateBp,
                  vatAmount: BigInt(l.vat),
                  costAmount: BigInt(l.cost),
                })),
              },
            },
          });

          const accounts = await tx.moneyAccount.findMany({ where: { organizationId: auth.orgId, deletedAt: null }, select: { id: true, type: true }, orderBy: { createdAt: "asc" } });
          const accountId =
            input.method === "CASH" ? reg.moneyAccountId : ((accounts.find((a) => a.type === (input.method === "CARD" ? "BANK" : "EWALLET")) ?? accounts.find((a) => a.type === "BANK"))?.id ?? reg.moneyAccountId);
          const category = await tx.moneyCategory.findFirst({ where: { organizationId: auth.orgId, name: "Возвраты покупателям", isSystem: true }, select: { id: true } });
          if (money > 0) {
            const pay = await tx.payment.create({ data: { organizationId: auth.orgId, saleId: input.id, accountId, method: input.method, status: "REFUNDED", amount: BigInt(money) } });
            await tx.moneyAccount.update({ where: { id: accountId }, data: { balance: { decrement: BigInt(money) } } });
            await tx.moneyTransaction.create({ data: { organizationId: auth.orgId, type: "EXPENSE", accountId, categoryId: category?.id, amount: BigInt(money), occurredAt: now, comment: `Возврат № ${number} по чеку № ${original.number}`, sourceType: "payment", sourceId: pay.id, createdById: auth.membershipId } });
          }
          if (original.customerId) {
            if (bonusBack) await tx.bonusTransaction.create({ data: { organizationId: auth.orgId, customerId: original.customerId, saleId: input.id, type: "ADJUST", amount: BigInt(bonusBack), comment: `Возврат бонусов: возврат № ${number} по чеку № ${original.number}` } });
            if (bonusClaw) await tx.bonusTransaction.create({ data: { organizationId: auth.orgId, customerId: original.customerId, saleId: input.id, type: "ADJUST", amount: BigInt(-bonusClaw), comment: `Списаны начисленные за возвращённый товар (чек № ${original.number})` } });
            await tx.customer.update({ where: { id: original.customerId }, data: { bonusBalance: { increment: BigInt(bonusBack - bonusClaw) }, totalSpent: { decrement: BigInt(total) } } });
          }

          for (const l of lines) {
            if (!l.item.variant.product.trackStock || l.item.variant.product.type !== "GOOD") continue;
            const qty = new Prisma.Decimal(l.quantity);
            await tx.stockBalance.upsert({
              where: { warehouseId_variantId: { warehouseId: reg.warehouseId, variantId: l.item.variantId } },
              create: { organizationId: auth.orgId, warehouseId: reg.warehouseId, variantId: l.item.variantId, quantity: qty, avgCost: BigInt(l.unitCost) },
              update: { quantity: { increment: qty } },
            });
            await tx.stockMovement.create({
              data: { organizationId: auth.orgId, warehouseId: reg.warehouseId, variantId: l.item.variantId, type: "REFUND", quantity: qty, unitCost: BigInt(l.unitCost), totalCost: BigInt(l.cost), sourceType: "sale", sourceId: input.id, occurredAt: now, createdById: auth.membershipId },
            });
          }

          const receipt = await tx.fiscalReceipt.create({ data: { organizationId: auth.orgId, registerId: reg.id, shiftId: shift.id, saleId: input.id, kind: "REFUND", provider: reg.ofdProvider, requestPayload: { number, refundOf: original.number, total } } });
          await this.audit.log(auth, "sale.refund", { type: "Sale", id: input.id }, { refundOf: original.number, number, total, method: input.method, reason: input.reason ?? null }, tx);
          return receipt.id;
        },
        { timeout: 20_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const again = await this.prisma.sale.findFirst({ where: { id: input.id, organizationId: auth.orgId }, select: { id: true } });
        if (again) return this.saleView(auth, input.id);
      }
      throw e;
    }
    await this.ofd.send(receiptId).catch(() => undefined);
    const view = await this.saleView(auth, input.id);
    await this.notify(auth.orgId, "sale.refunded", view).catch(() => undefined);
    return view;
  }
}
