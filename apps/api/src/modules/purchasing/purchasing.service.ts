import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PURCHASE_ORDER_STATUSES, type PurchaseListInput, type PurchaseOrderInput, type PurchaseReceiveInput, type SupplierInput, type SupplierPaymentInput, type UpdateSupplierInput } from "@kassa/shared";
import type { OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { nextNumber } from "../pos/pos.service";
import { StockService } from "../stock/stock.service";

type Tx = Prisma.TransactionClient;
const n = (v: bigint | number | Prisma.Decimal | null | undefined) => Number(v ?? 0);
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const STATUS_LABEL = Object.fromEntries(PURCHASE_ORDER_STATUSES.map((s) => [s.value, s.label])) as Record<string, string>;

/**
 * Закупки. Заказ поставщику: черновик → заказан → принят (частично или полностью).
 * Приёмка создаёт складской приход, привязанный к заказу; сумма прихода становится долгом перед поставщиком.
 * Оплата поставщику уменьшает долг и деньги на выбранном счёте; оплата вперёд — это аванс (долг уходит в минус).
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
  ) {}

  private branchFilter(auth: OrgContext) {
    return auth.allBranches ? {} : { branchId: { in: auth.branchIds } };
  }

  // ───────────── Поставщики ─────────────

  async suppliers(auth: OrgContext, q?: string) {
    const text = q?.trim();
    const rows = await this.prisma.supplier.findMany({
      where: { organizationId: auth.orgId, deletedAt: null, ...(text ? { OR: [{ name: { contains: text, mode: "insensitive" } }, { bin: { contains: text } }, { phone: { contains: text } }] } : {}) },
      orderBy: { name: "asc" },
      take: 500,
      select: {
        id: true,
        name: true,
        bin: true,
        contactName: true,
        phone: true,
        email: true,
        balance: true,
        _count: { select: { purchaseOrders: { where: { deletedAt: null, status: { in: ["DRAFT", "SENT", "PARTIALLY_RECEIVED"] } } } } },
        purchaseOrders: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    });
    return rows.map(({ _count, purchaseOrders, balance, ...s }) => ({ ...s, balance: n(balance), openOrders: _count.purchaseOrders, lastOrderAt: purchaseOrders[0]?.createdAt ?? null }));
  }

  async supplier(auth: OrgContext, id: string) {
    const s = await this.prisma.supplier.findFirst({
      where: { id, organizationId: auth.orgId, deletedAt: null },
      select: { id: true, name: true, bin: true, contactName: true, phone: true, email: true, address: true, iban: true, note: true, balance: true, createdAt: true },
    });
    if (!s) throw notFound("Поставщик");
    const [orders, payments, receipts] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where: { supplierId: id, deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, number: true, status: true, total: true, paidAmount: true, createdAt: true } }),
      this.prisma.moneyTransaction.findMany({ where: { organizationId: auth.orgId, supplierId: id, deletedAt: null, sourceType: "supplier_payment" }, orderBy: { occurredAt: "desc" }, take: 20, select: { id: true, amount: true, occurredAt: true, comment: true, account: { select: { name: true } } } }),
      this.prisma.stockDocument.findMany({ where: { supplierId: id, type: "RECEIPT", deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, number: true, totalCost: true, postedAt: true, purchaseOrder: { select: { number: true } } } }),
    ]);
    return {
      ...s,
      balance: n(s.balance),
      orders: orders.map((o) => ({ ...o, statusLabel: STATUS_LABEL[o.status], total: n(o.total), paidAmount: n(o.paidAmount) })),
      payments: payments.map((p) => ({ id: p.id, amount: n(p.amount), at: p.occurredAt, comment: p.comment, account: p.account.name })),
      receipts: receipts.map((r) => ({ id: r.id, number: r.number, total: n(r.totalCost), at: r.postedAt, order: r.purchaseOrder?.number ?? null })),
    };
  }

  private async nameFree(auth: OrgContext, name: string, exceptId?: string) {
    const dup = await this.prisma.supplier.findFirst({ where: { organizationId: auth.orgId, deletedAt: null, name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
    if (dup) throw new AppError("supplier_exists", `Поставщик «${name}» уже есть`, HttpStatus.CONFLICT, { fields: { name: "Такой поставщик уже есть" } });
  }

  async createSupplier(auth: OrgContext, input: SupplierInput) {
    await this.nameFree(auth, input.name);
    const s = await this.prisma.supplier.create({ data: { organizationId: auth.orgId, ...input } });
    await this.audit.log(auth, "supplier.create", { type: "Supplier", id: s.id }, { name: s.name, bin: s.bin });
    return this.supplier(auth, s.id);
  }

  async updateSupplier(auth: OrgContext, id: string, input: UpdateSupplierInput) {
    const before = await this.prisma.supplier.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null } });
    if (!before) throw notFound("Поставщик");
    if (input.name) await this.nameFree(auth, input.name, id);
    await this.prisma.supplier.update({ where: { id }, data: input });
    const changed = Object.keys(input).filter((k) => input[k as keyof typeof input] !== undefined && input[k as keyof typeof input] !== before[k as keyof typeof before]);
    if (changed.length) await this.audit.log(auth, "supplier.update", { type: "Supplier", id }, { before: Object.fromEntries(changed.map((k) => [k, before[k as keyof typeof before]])), after: Object.fromEntries(changed.map((k) => [k, input[k as keyof typeof input]])) });
    return this.supplier(auth, id);
  }

  /** Удаление (мягкое): только без долга и без незакрытых заказов — иначе потеряются взаиморасчёты. */
  async deleteSupplier(auth: OrgContext, id: string) {
    const s = await this.prisma.supplier.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null }, select: { name: true, balance: true, _count: { select: { purchaseOrders: { where: { deletedAt: null, status: { in: ["DRAFT", "SENT", "PARTIALLY_RECEIVED"] } } } } } } });
    if (!s) throw notFound("Поставщик");
    if (n(s.balance) !== 0) throw new AppError("supplier_has_balance", n(s.balance) > 0 ? `Есть долг перед поставщиком ${(n(s.balance) / 100).toLocaleString("ru-RU")} ₸ — сначала оплатите.` : "У поставщика остался ваш аванс — сначала закройте его приходом.", HttpStatus.CONFLICT);
    if (s._count.purchaseOrders) throw new AppError("supplier_has_orders", "У поставщика есть незакрытые заказы — примите или отмените их.", HttpStatus.CONFLICT);
    await this.prisma.supplier.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log(auth, "supplier.delete", { type: "Supplier", id }, { name: s.name });
  }

  /** Счета, с которых можно платить поставщику. */
  async accounts(auth: OrgContext) {
    const rows = await this.prisma.moneyAccount.findMany({ where: { organizationId: auth.orgId, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, type: true, balance: true } });
    return rows.map((a) => ({ ...a, balance: n(a.balance) }));
  }

  // ───────────── Заказы поставщикам ─────────────

  async orders(auth: OrgContext, q: PurchaseListInput) {
    const text = q.q?.trim();
    const where: Prisma.PurchaseOrderWhereInput = {
      organizationId: auth.orgId,
      deletedAt: null,
      warehouse: this.branchFilter(auth),
      ...(q.status === "OPEN" ? { status: { in: ["DRAFT", "SENT", "PARTIALLY_RECEIVED"] } } : q.status ? { status: q.status } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(text ? (/^\d{1,9}$/.test(text) ? { number: text.padStart(5, "0") } : { OR: [{ supplier: { name: { contains: text, mode: "insensitive" } } }, { items: { some: { variant: { product: { name: { contains: text, mode: "insensitive" } } } } } }] }) : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.purchaseOrder.count({ where }),
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        select: { id: true, number: true, status: true, total: true, paidAmount: true, expectedAt: true, createdAt: true, supplier: { select: { id: true, name: true } }, items: { select: { quantity: true, receivedQty: true } } },
      }),
    ]);
    return {
      total,
      items: rows.map(({ items, ...o }) => ({
        ...o,
        statusLabel: STATUS_LABEL[o.status],
        total: n(o.total),
        paidAmount: n(o.paidAmount),
        positions: items.length,
        progress: items.reduce((s, i) => s + n(i.quantity), 0) ? items.reduce((s, i) => s + Math.min(n(i.receivedQty), n(i.quantity)), 0) / items.reduce((s, i) => s + n(i.quantity), 0) : 0,
      })),
    };
  }

  async order(auth: OrgContext, id: string) {
    const o = await this.prisma.purchaseOrder.findFirst({
      where: { id, organizationId: auth.orgId, deletedAt: null, warehouse: this.branchFilter(auth) },
      select: {
        id: true,
        number: true,
        status: true,
        total: true,
        paidAmount: true,
        expectedAt: true,
        comment: true,
        createdAt: true,
        createdById: true,
        supplier: { select: { id: true, name: true, phone: true, email: true, balance: true } },
        warehouse: { select: { id: true, name: true } },
        items: { orderBy: { id: "asc" }, select: { id: true, quantity: true, receivedQty: true, unitCost: true, variant: { select: { id: true, sku: true, product: { select: { name: true, unit: { select: { shortName: true } } } }, barcodes: { take: 1, select: { code: true } } } } } },
        receipts: { orderBy: { createdAt: "asc" }, select: { id: true, number: true, totalCost: true, postedAt: true } },
      },
    });
    if (!o) throw notFound("Заказ");
    const author = o.createdById ? await this.prisma.membership.findUnique({ where: { id: o.createdById }, select: { user: { select: { fullName: true, email: true } } } }) : null;
    const received = o.receipts.reduce((s, r) => s + n(r.totalCost), 0);
    return {
      id: o.id,
      number: o.number,
      status: o.status,
      statusLabel: STATUS_LABEL[o.status],
      total: n(o.total),
      paidAmount: n(o.paidAmount),
      receivedAmount: received,
      expectedAt: o.expectedAt,
      comment: o.comment,
      createdAt: o.createdAt,
      author: author ? author.user.fullName || author.user.email : null,
      supplier: { ...o.supplier, balance: n(o.supplier.balance) },
      warehouse: o.warehouse,
      items: o.items.map((i) => ({
        id: i.id,
        variantId: i.variant.id,
        name: i.variant.product.name,
        sku: i.variant.sku,
        barcode: i.variant.barcodes[0]?.code ?? "",
        unit: i.variant.product.unit.shortName,
        quantity: n(i.quantity),
        receivedQty: n(i.receivedQty),
        unitCost: n(i.unitCost),
        total: Math.round(n(i.unitCost) * n(i.quantity)),
      })),
      receipts: o.receipts.map((r) => ({ id: r.id, number: r.number, total: n(r.totalCost), at: r.postedAt })),
    };
  }

  /** Проверяет товары заказа: свои, не удалённые, со складским учётом, целые штуки — целыми. */
  private async checkItems(tx: Tx, auth: OrgContext, items: PurchaseOrderInput["items"]) {
    const variants = await tx.productVariant.findMany({
      where: { id: { in: items.map((i) => i.variantId) }, organizationId: auth.orgId, deletedAt: null, product: { deletedAt: null } },
      select: { id: true, product: { select: { name: true, type: true, trackStock: true, unit: { select: { shortName: true, isFractional: true } } } } },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    for (const it of items) {
      const v = byId.get(it.variantId);
      if (!v) throw new AppError("product_not_found", "Товар из заказа не найден — возможно, его удалили.", HttpStatus.UNPROCESSABLE_ENTITY);
      if (v.product.type !== "GOOD" || !v.product.trackStock) throw new AppError("validation", `«${v.product.name}» — услуга, её не закупают на склад`, HttpStatus.BAD_REQUEST);
      if (!v.product.unit.isFractional && !Number.isInteger(it.quantity)) throw new AppError("validation", `«${v.product.name}» заказывается только целыми ${v.product.unit.shortName}`, HttpStatus.BAD_REQUEST);
    }
  }

  private async supplierOf(tx: Tx, auth: OrgContext, id: string) {
    const s = await tx.supplier.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null }, select: { id: true, name: true } });
    if (!s) throw notFound("Поставщик");
    return s;
  }

  private async warehouseOf(tx: Tx, auth: OrgContext, id?: string) {
    const w = await tx.warehouse.findFirst({ where: { organizationId: auth.orgId, deletedAt: null, ...this.branchFilter(auth), ...(id ? { id } : {}) }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!w) throw notFound("Склад");
    return w;
  }

  async createOrder(auth: OrgContext, input: PurchaseOrderInput) {
    const id = await this.prisma.$transaction(async (tx) => {
      const s = await this.supplierOf(tx, auth, input.supplierId);
      const w = await this.warehouseOf(tx, auth, input.warehouseId);
      await this.checkItems(tx, auth, input.items);
      const number = String(await nextNumber(tx, auth.orgId, "purchase_order")).padStart(5, "0");
      const total = input.items.reduce((sum, i) => sum + Math.round(i.unitCost * i.quantity), 0);
      const o = await tx.purchaseOrder.create({
        data: {
          organizationId: auth.orgId,
          supplierId: s.id,
          warehouseId: w.id,
          number,
          expectedAt: input.expectedAt ? new Date(input.expectedAt) : null,
          comment: input.comment || null,
          total: BigInt(total),
          createdById: auth.membershipId,
          items: { create: input.items.map((i) => ({ organizationId: auth.orgId, variantId: i.variantId, quantity: new Prisma.Decimal(i.quantity), unitCost: BigInt(i.unitCost) })) },
        },
      });
      await this.audit.log(auth, "purchase_order.create", { type: "PurchaseOrder", id: o.id }, { number, supplier: s.name, total, items: input.items.length }, tx);
      return o.id;
    });
    return this.order(auth, id);
  }

  /** Заказ под блокировкой — смена статуса, приёмка и оплата не пересекаются. */
  private async lockOrder(tx: Tx, auth: OrgContext, id: string) {
    const found = await tx.purchaseOrder.findFirst({ where: { id, organizationId: auth.orgId, deletedAt: null, warehouse: this.branchFilter(auth) }, select: { id: true } });
    if (!found) throw notFound("Заказ");
    await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${found.id}::uuid FOR UPDATE`;
    return tx.purchaseOrder.findUniqueOrThrow({
      where: { id: found.id },
      select: { id: true, number: true, status: true, total: true, paidAmount: true, supplierId: true, warehouseId: true, supplier: { select: { name: true } }, items: { select: { id: true, variantId: true, quantity: true, receivedQty: true, unitCost: true } } },
    });
  }

  /** Изменить заказ можно, пока по нему ничего не принято. */
  async updateOrder(auth: OrgContext, id: string, input: PurchaseOrderInput) {
    await this.prisma.$transaction(async (tx) => {
      const o = await this.lockOrder(tx, auth, id);
      if (o.status !== "DRAFT" && o.status !== "SENT") throw new AppError("order_locked", `Заказ «${STATUS_LABEL[o.status]}» изменить нельзя.`, HttpStatus.CONFLICT);
      const s = await this.supplierOf(tx, auth, input.supplierId);
      const w = await this.warehouseOf(tx, auth, input.warehouseId ?? o.warehouseId);
      await this.checkItems(tx, auth, input.items);
      const total = input.items.reduce((sum, i) => sum + Math.round(i.unitCost * i.quantity), 0);
      if (o.supplierId !== s.id && n(o.paidAmount) > 0) throw new AppError("order_paid", "По заказу уже есть оплата — поставщика сменить нельзя.", HttpStatus.CONFLICT);
      await tx.purchaseOrderItem.deleteMany({ where: { orderId: o.id } });
      await tx.purchaseOrder.update({
        where: { id: o.id },
        data: {
          supplierId: s.id,
          warehouseId: w.id,
          expectedAt: input.expectedAt ? new Date(input.expectedAt) : null,
          comment: input.comment || null,
          total: BigInt(total),
          items: { create: input.items.map((i) => ({ organizationId: auth.orgId, variantId: i.variantId, quantity: new Prisma.Decimal(i.quantity), unitCost: BigInt(i.unitCost) })) },
        },
      });
      await this.audit.log(auth, "purchase_order.update", { type: "PurchaseOrder", id: o.id }, { number: o.number, total, items: input.items.length }, tx);
    });
    return this.order(auth, id);
  }

  async setStatus(auth: OrgContext, id: string, action: "send" | "cancel" | "close") {
    await this.prisma.$transaction(async (tx) => {
      const o = await this.lockOrder(tx, auth, id);
      const received = o.items.some((i) => n(i.receivedQty) > 0);
      let next: "SENT" | "CANCELLED" | "RECEIVED";
      if (action === "send") {
        if (o.status !== "DRAFT") throw new AppError("order_locked", "Заказ уже отправлен.", HttpStatus.CONFLICT);
        next = "SENT";
      } else if (action === "cancel") {
        if (received) throw new AppError("order_received", "По заказу уже принят товар — отменить нельзя. Закройте заказ, если остальное не придёт.", HttpStatus.CONFLICT);
        if (o.status === "CANCELLED" || o.status === "RECEIVED") throw new AppError("order_locked", "Заказ уже закрыт.", HttpStatus.CONFLICT);
        if (n(o.paidAmount) > 0) throw new AppError("order_paid", "По заказу есть оплата (аванс). Отмена оставит аванс на поставщике — сначала договоритесь о возврате денег.", HttpStatus.CONFLICT);
        next = "CANCELLED";
      } else {
        if (o.status !== "PARTIALLY_RECEIVED") throw new AppError("order_locked", "Закрыть можно только частично принятый заказ.", HttpStatus.CONFLICT);
        next = "RECEIVED";
      }
      await tx.purchaseOrder.update({ where: { id: o.id }, data: { status: next } });
      await this.audit.log(auth, `purchase_order.${action}`, { type: "PurchaseOrder", id: o.id }, { number: o.number, from: o.status, to: next }, tx);
    });
    return this.order(auth, id);
  }

  /**
   * Приёмка: проводит приход на склад заказа (остаток, себестоимость, долг перед поставщиком)
   * и отмечает принятое количество. Больше заказанного принять нельзя — излишек оформляется отдельным приходом.
   */
  async receive(auth: OrgContext, id: string, input: PurchaseReceiveInput) {
    await this.prisma.$transaction(
      async (tx) => {
        const o = await this.lockOrder(tx, auth, id);
        if (o.status === "CANCELLED" || o.status === "RECEIVED") throw new AppError("order_locked", "Заказ закрыт — принимать по нему нельзя.", HttpStatus.CONFLICT);
        const byId = new Map(o.items.map((i) => [i.id, i]));
        const seen = new Set<string>();
        const lines = input.items.map((it) => {
          const item = byId.get(it.orderItemId);
          if (!item || seen.has(it.orderItemId)) throw new AppError("validation", "Позиция не из этого заказа", HttpStatus.BAD_REQUEST);
          seen.add(it.orderItemId);
          const left = round3(n(item.quantity) - n(item.receivedQty));
          if (it.quantity > left + 1e-9) throw new AppError("receive_too_much", left > 0 ? `Принять можно не больше ${left} — пришло больше заказанного? Излишек оформите отдельным приходом.` : "Эта позиция уже принята полностью.", HttpStatus.UNPROCESSABLE_ENTITY);
          return { item, quantity: it.quantity, unitCost: it.unitCost ?? n(item.unitCost) };
        });
        await this.stock.receiptTx(tx, auth, { warehouseId: o.warehouseId, comment: input.comment || `Приёмка по заказу № ${o.number}`, items: lines.map((l) => ({ variantId: l.item.variantId, quantity: l.quantity, unitCost: l.unitCost })) }, { supplierId: o.supplierId, purchaseOrderId: o.id });
        for (const l of lines) await tx.purchaseOrderItem.update({ where: { id: l.item.id }, data: { receivedQty: { increment: new Prisma.Decimal(l.quantity) } } });
        const after = await tx.purchaseOrderItem.findMany({ where: { orderId: o.id }, select: { quantity: true, receivedQty: true } });
        const done = after.every((i) => n(i.receivedQty) >= n(i.quantity) - 1e-9);
        await tx.purchaseOrder.update({ where: { id: o.id }, data: { status: done ? "RECEIVED" : "PARTIALLY_RECEIVED" } });
        await this.audit.log(auth, "purchase_order.receive", { type: "PurchaseOrder", id: o.id }, { number: o.number, positions: lines.length, done }, tx);
      },
      { timeout: 30_000 },
    );
    return this.order(auth, id);
  }

  /** Оплата поставщику: деньги уходят со счёта, долг уменьшается; с заказом — растёт оплаченная сумма заказа. */
  async pay(auth: OrgContext, supplierId: string, input: SupplierPaymentInput) {
    await this.prisma.$transaction(async (tx) => {
      const s = await this.supplierOf(tx, auth, supplierId);
      const account = await tx.moneyAccount.findFirst({ where: { id: input.accountId, organizationId: auth.orgId, deletedAt: null }, select: { id: true, name: true } });
      if (!account) throw notFound("Счёт");
      if (input.orderId) {
        const o = await this.lockOrder(tx, auth, input.orderId);
        if (o.supplierId !== s.id) throw new AppError("validation", "Заказ другого поставщика", HttpStatus.BAD_REQUEST);
        if (o.status === "CANCELLED") throw new AppError("order_locked", "Заказ отменён — оплачивать его нельзя.", HttpStatus.CONFLICT);
        const left = n(o.total) - n(o.paidAmount);
        if (input.amount > left) throw new AppError("overpay", left > 0 ? `По заказу осталось оплатить ${(left / 100).toLocaleString("ru-RU")} ₸.` : "Заказ уже оплачен полностью.", HttpStatus.UNPROCESSABLE_ENTITY, { fields: { amount: "Больше остатка по заказу" } });
        await tx.purchaseOrder.update({ where: { id: o.id }, data: { paidAmount: { increment: BigInt(input.amount) } } });
      }
      const category = await tx.moneyCategory.findFirst({ where: { organizationId: auth.orgId, name: "Закупка товара", isSystem: true }, select: { id: true } });
      await tx.moneyAccount.update({ where: { id: account.id }, data: { balance: { decrement: BigInt(input.amount) } } });
      await tx.supplier.update({ where: { id: s.id }, data: { balance: { decrement: BigInt(input.amount) } } });
      await tx.moneyTransaction.create({
        data: { organizationId: auth.orgId, type: "EXPENSE", accountId: account.id, categoryId: category?.id, supplierId: s.id, amount: BigInt(input.amount), occurredAt: new Date(), comment: input.comment || `Оплата поставщику ${s.name}`, sourceType: "supplier_payment", sourceId: input.orderId ?? s.id, createdById: auth.membershipId },
      });
      await this.audit.log(auth, "supplier.payment", { type: "Supplier", id: s.id }, { amount: input.amount, account: account.name, orderId: input.orderId ?? null }, tx);
    });
    return this.supplier(auth, supplierId);
  }
}
