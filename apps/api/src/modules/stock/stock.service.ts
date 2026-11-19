import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, type StockDocumentType, type StockMovementType } from "@prisma/client";
import type { StockDocListInput, StockInventoryInput, StockReceiptInput, StockWriteOffInput, StockTransferInput } from "@kassa/shared";
import { can, type OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { nextNumber } from "../pos/pos.service";

type Tx = Prisma.TransactionClient;
const n = (v: bigint | number | Prisma.Decimal | null | undefined) => Number(v ?? 0);
const round3 = (v: number) => Math.round(v * 1000) / 1000;

const TYPE_LABEL = { RECEIPT: "Приход", WRITE_OFF: "Списание", INVENTORY: "Ревизия", TRANSFER: "Перемещение" };

/**
 * Складские документы: приход, списание, ревизия. Проводятся сразу при создании —
 * остаток, средняя себестоимость и журнал движений меняются в одной транзакции с документом.
 * Строки остатков блокируются (FOR UPDATE), поэтому параллельная продажа не «потеряется» между чтением и записью.
 */
@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private branchFilter(auth: OrgContext) {
    return auth.allBranches ? {} : { branchId: { in: auth.branchIds } };
  }

  async warehouses(auth: OrgContext) {
    return this.prisma.warehouse.findMany({
      where: { organizationId: auth.orgId, deletedAt: null, ...this.branchFilter(auth) },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true, branch: { select: { id: true, name: true } } },
    });
  }

  private async warehouse(auth: OrgContext, tx: Tx, id?: string) {
    const w = await tx.warehouse.findFirst({ where: { organizationId: auth.orgId, deletedAt: null, ...this.branchFilter(auth), ...(id ? { id } : {}) }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
    if (!w) throw notFound("Склад");
    return w;
  }

  /** Товары документа (только своей компании) + текущие остатки на складе с блокировкой строк. */
  private async load(auth: OrgContext, tx: Tx, warehouseId: string, ids: string[]) {
    const variants = await tx.productVariant.findMany({
      where: { id: { in: ids }, organizationId: auth.orgId, deletedAt: null, product: { deletedAt: null } },
      select: { id: true, purchasePrice: true, product: { select: { name: true, type: true, trackStock: true, unit: { select: { shortName: true, isFractional: true } } } } },
    });
    const byId = new Map(variants.map((v) => [v.id, v]));
    for (const id of ids) {
      const v = byId.get(id);
      if (!v) throw new AppError("product_not_found", "Товар из документа не найден — возможно, его удалили.", HttpStatus.UNPROCESSABLE_ENTITY);
      if (v.product.type !== "GOOD" || !v.product.trackStock) throw new AppError("validation", `«${v.product.name}» — услуга или товар без учёта остатков`, HttpStatus.BAD_REQUEST);
    }
    // Missing balances must also participate in locking (first receipt/transfer).
    for (const id of [...ids].sort()) await tx.stockBalance.createMany({ data: [{ organizationId: auth.orgId, warehouseId, variantId: id, quantity: 0, avgCost: 0 }], skipDuplicates: true });
    const locked = ids.length
      ? await tx.$queryRaw<{ variantId: string; quantity: Prisma.Decimal; avgCost: bigint }[]>`
          SELECT "variantId", quantity, "avgCost" FROM "StockBalance"
          WHERE "warehouseId" = ${warehouseId}::uuid AND "variantId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY "variantId" FOR UPDATE`
      : [];
    const balances = new Map(locked.map((b) => [b.variantId, { qty: n(b.quantity), avgCost: n(b.avgCost) }]));
    const checkQty = (id: string, q: number) => {
      const v = byId.get(id)!;
      if (!v.product.unit.isFractional && !Number.isInteger(q)) throw new AppError("validation", `«${v.product.name}» учитывается только целыми ${v.product.unit.shortName}`, HttpStatus.BAD_REQUEST);
    };
    return { byId, balances, checkQty };
  }

  private async setBalance(tx: Tx, orgId: string, warehouseId: string, variantId: string, qty: number, avgCost: number) {
    await tx.stockBalance.upsert({
      where: { warehouseId_variantId: { warehouseId, variantId } },
      create: { organizationId: orgId, warehouseId, variantId, quantity: new Prisma.Decimal(qty), avgCost: BigInt(avgCost) },
      update: { quantity: new Prisma.Decimal(qty), avgCost: BigInt(avgCost) },
    });
  }

  private movement(tx: Tx, auth: OrgContext, d: { warehouseId: string; variantId: string; type: StockMovementType; qty: number; unitCost: number; docId: string; at: Date }) {
    return tx.stockMovement.create({
      data: {
        organizationId: auth.orgId,
        warehouseId: d.warehouseId,
        variantId: d.variantId,
        type: d.type,
        quantity: new Prisma.Decimal(d.qty),
        unitCost: BigInt(d.unitCost),
        totalCost: BigInt(Math.round(d.unitCost * d.qty)),
        sourceType: "stock_document",
        sourceId: d.docId,
        occurredAt: d.at,
        createdById: auth.membershipId,
      },
    });
  }

  private async newDoc(tx: Tx, auth: OrgContext, type: StockDocumentType, data: Omit<Prisma.StockDocumentUncheckedCreateInput, "organizationId" | "type" | "number" | "status">) {
    const number = String(await nextNumber(tx, auth.orgId, `stock_document:${type}`)).padStart(5, "0");
    return tx.stockDocument.create({ data: { ...data, organizationId: auth.orgId, type, number, status: "POSTED", postedAt: new Date(), createdById: auth.membershipId }, select: { id: true, number: true } });
  }

  /** Приход: увеличивает остаток, пересчитывает среднюю себестоимость и обновляет закупочную цену товара. */
  async receipt(auth: OrgContext, input: StockReceiptInput) {
    const id = await this.prisma.$transaction((tx) => this.receiptTx(tx, auth, input), { timeout: 30_000 });
    return this.document(auth, id);
  }

  /**
   * Приход внутри чужой транзакции (приёмка заказа поставщику). Если указан поставщик —
   * на сумму прихода растёт долг перед ним (Supplier.balance), оплата его уменьшает.
   */
  async receiptTx(tx: Tx, auth: OrgContext, input: StockReceiptInput, link: { supplierId?: string; purchaseOrderId?: string } = {}): Promise<string> {
        const wh = await this.warehouse(auth, tx, input.warehouseId);
        const { balances, checkQty } = await this.load(auth, tx, wh.id, input.items.map((i) => i.variantId));
        let supplierId: string | null = link.supplierId ?? null;
        if (!supplierId && input.supplier) {
          const found = await tx.supplier.findFirst({ where: { organizationId: auth.orgId, deletedAt: null, name: { equals: input.supplier, mode: "insensitive" } }, select: { id: true } });
          supplierId = found?.id ?? (await tx.supplier.create({ data: { organizationId: auth.orgId, name: input.supplier }, select: { id: true } })).id;
        }
        const totalCost = input.items.reduce((s, i) => s + Math.round(i.unitCost * i.quantity), 0);
        const doc = await this.newDoc(tx, auth, "RECEIPT", { warehouseId: wh.id, supplierId, purchaseOrderId: link.purchaseOrderId ?? null, comment: input.comment || null, totalCost: BigInt(totalCost) });
        if (supplierId && totalCost) await tx.supplier.update({ where: { id: supplierId }, data: { balance: { increment: BigInt(totalCost) } } });
        const at = new Date();
        for (const it of input.items) {
          checkQty(it.variantId, it.quantity);
          const b = balances.get(it.variantId) ?? { qty: 0, avgCost: 0 };
          // Средняя себестоимость: по положительному остатку; если остатка не было (или он в минусе) — цена прихода.
          const base = Math.max(b.qty, 0);
          const avg = base > 0 ? Math.round((base * b.avgCost + it.quantity * it.unitCost) / (base + it.quantity)) : it.unitCost;
          await this.setBalance(tx, auth.orgId, wh.id, it.variantId, round3(b.qty + it.quantity), avg);
          await tx.stockDocumentItem.create({ data: { organizationId: auth.orgId, documentId: doc.id, variantId: it.variantId, quantity: new Prisma.Decimal(it.quantity), unitCost: BigInt(it.unitCost) } });
          await this.movement(tx, auth, { warehouseId: wh.id, variantId: it.variantId, type: "RECEIPT", qty: it.quantity, unitCost: it.unitCost, docId: doc.id, at });
          if (it.unitCost > 0) await tx.productVariant.update({ where: { id: it.variantId }, data: { purchasePrice: BigInt(it.unitCost) } });
        }
        await this.audit.log(auth, "stock.receipt", { type: "StockDocument", id: doc.id }, { number: doc.number, items: input.items.length, totalCost, supplier: input.supplier ?? null, purchaseOrderId: link.purchaseOrderId ?? null }, tx);
        return doc.id;
  }

  /** Списание: порча, бой, истёк срок. Больше, чем есть на складе, списать нельзя. */
  async writeOff(auth: OrgContext, input: StockWriteOffInput) {
    const id = await this.prisma.$transaction(
      async (tx) => {
        const wh = await this.warehouse(auth, tx, input.warehouseId);
        const { byId, balances, checkQty } = await this.load(auth, tx, wh.id, input.items.map((i) => i.variantId));
        let totalCost = 0;
        const rows = input.items.map((it) => {
          checkQty(it.variantId, it.quantity);
          const b = balances.get(it.variantId) ?? { qty: 0, avgCost: 0 };
          if (it.quantity > b.qty + 1e-9) {
            const v = byId.get(it.variantId)!;
            throw new AppError("not_enough_stock", `«${v.product.name}»: на складе ${Math.max(b.qty, 0)} ${v.product.unit.shortName} — списать ${it.quantity} нельзя`, HttpStatus.UNPROCESSABLE_ENTITY);
          }
          const unitCost = b.avgCost || n(byId.get(it.variantId)!.purchasePrice);
          totalCost += Math.round(unitCost * it.quantity);
          return { ...it, b, unitCost };
        });
        const doc = await this.newDoc(tx, auth, "WRITE_OFF", { warehouseId: wh.id, reason: input.reason, totalCost: BigInt(totalCost) });
        const at = new Date();
        for (const r of rows) {
          await this.setBalance(tx, auth.orgId, wh.id, r.variantId, round3(r.b.qty - r.quantity), r.b.avgCost || r.unitCost);
          await tx.stockDocumentItem.create({ data: { organizationId: auth.orgId, documentId: doc.id, variantId: r.variantId, quantity: new Prisma.Decimal(r.quantity), unitCost: BigInt(r.unitCost) } });
          await this.movement(tx, auth, { warehouseId: wh.id, variantId: r.variantId, type: "WRITE_OFF", qty: -r.quantity, unitCost: r.unitCost, docId: doc.id, at });
        }
        await this.audit.log(auth, "stock.write_off", { type: "StockDocument", id: doc.id }, { number: doc.number, reason: input.reason, totalCost }, tx);
        return doc.id;
      },
      { timeout: 30_000 },
    );
    return this.document(auth, id);
  }

  /**
   * Ревизия: фактический остаток = посчитанному. Учётный остаток берётся в момент проведения (с блокировкой),
   * разница идёт излишком или недостачей по средней себестоимости. Меняются только перечисленные товары.
   */
  async inventory(auth: OrgContext, input: StockInventoryInput) {
    const id = await this.prisma.$transaction(
      async (tx) => {
        const wh = await this.warehouse(auth, tx, input.warehouseId);
        const { byId, balances, checkQty } = await this.load(auth, tx, wh.id, input.items.map((i) => i.variantId));
        let totalCost = 0;
        const rows = input.items.map((it) => {
          checkQty(it.variantId, it.countedQty);
          const b = balances.get(it.variantId) ?? { qty: 0, avgCost: 0 };
          const unitCost = b.avgCost || n(byId.get(it.variantId)!.purchasePrice);
          const diff = round3(it.countedQty - b.qty);
          totalCost += Math.round(unitCost * diff);
          return { ...it, b, unitCost, diff };
        });
        const doc = await this.newDoc(tx, auth, "INVENTORY", { warehouseId: wh.id, comment: input.comment || null, totalCost: BigInt(totalCost) });
        const at = new Date();
        for (const r of rows) {
          await tx.stockDocumentItem.create({
            data: { organizationId: auth.orgId, documentId: doc.id, variantId: r.variantId, quantity: new Prisma.Decimal(r.diff), unitCost: BigInt(r.unitCost), expectedQty: new Prisma.Decimal(r.b.qty), countedQty: new Prisma.Decimal(r.countedQty) },
          });
          if (r.diff === 0) continue;
          await this.setBalance(tx, auth.orgId, wh.id, r.variantId, r.countedQty, r.b.avgCost || r.unitCost);
          await this.movement(tx, auth, { warehouseId: wh.id, variantId: r.variantId, type: r.diff > 0 ? "INVENTORY_SURPLUS" : "INVENTORY_SHORTAGE", qty: r.diff, unitCost: r.unitCost, docId: doc.id, at });
        }
        const changed = rows.filter((r) => r.diff !== 0).length;
        await this.audit.log(auth, "stock.inventory", { type: "StockDocument", id: doc.id }, { number: doc.number, counted: rows.length, changed, totalCost }, tx);
        return doc.id;
      },
      { timeout: 30_000 },
    );
    return this.document(auth, id);
  }

  async list(auth: OrgContext, q: StockDocListInput) {
    const where: Prisma.StockDocumentWhereInput = { organizationId: auth.orgId, deletedAt: null, warehouse: this.branchFilter(auth), ...(q.type ? { type: q.type } : { type: { in: ["RECEIPT", "WRITE_OFF", "INVENTORY", "TRANSFER"] } }) };
    const [total, rows] = await Promise.all([
      this.prisma.stockDocument.count({ where }),
      this.prisma.stockDocument.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        select: { id: true, type: true, number: true, status: true, reason: true, comment: true, totalCost: true, postedAt: true, createdAt: true, createdById: true, warehouse: { select: { name: true } }, supplier: { select: { name: true } }, _count: { select: { items: true } } },
      }),
    ]);
    const authors = await this.authors(rows.map((r) => r.createdById));
    const showCost = can(auth, "stock.cost.view");
    return {
      total,
      page: q.page,
      limit: q.limit,
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        typeLabel: TYPE_LABEL[r.type as keyof typeof TYPE_LABEL] ?? r.type,
        number: r.number,
        status: r.status,
        warehouse: r.warehouse.name,
        supplier: r.supplier?.name ?? null,
        reason: r.reason,
        comment: r.comment,
        positions: r._count.items,
        totalCost: showCost ? n(r.totalCost) : null,
        postedAt: r.postedAt ?? r.createdAt,
        author: r.createdById ? (authors.get(r.createdById) ?? null) : null,
      })),
    };
  }

  async document(auth: OrgContext, id: string) {
    const d = await this.prisma.stockDocument.findFirst({
      where: { id, organizationId: auth.orgId, deletedAt: null, warehouse: this.branchFilter(auth) },
      select: {
        id: true,
        type: true,
        number: true,
        status: true,
        reason: true,
        comment: true,
        totalCost: true,
        postedAt: true,
        createdAt: true,
        createdById: true,
        warehouse: { select: { id: true, name: true } },
        targetWarehouse: { select: { id: true, name: true } },
        supplier: { select: { name: true } },
        items: { orderBy: { id: "asc" }, select: { quantity: true, unitCost: true, expectedQty: true, countedQty: true, variant: { select: { id: true, sku: true, product: { select: { name: true, unit: { select: { shortName: true } } } } } } } },
      },
    });
    if (!d) throw notFound("Документ");
    const showCost = can(auth, "stock.cost.view");
    const author = d.createdById ? ((await this.authors([d.createdById])).get(d.createdById) ?? null) : null;
    return {
      id: d.id,
      type: d.type,
      typeLabel: TYPE_LABEL[d.type as keyof typeof TYPE_LABEL] ?? d.type,
      number: d.number,
      status: d.status,
      warehouse: d.warehouse,
      targetWarehouse: d.targetWarehouse,
      supplier: d.supplier?.name ?? null,
      reason: d.reason,
      comment: d.comment,
      totalCost: showCost ? n(d.totalCost) : null,
      postedAt: d.postedAt ?? d.createdAt,
      author,
      items: d.items.map((i) => ({
        variantId: i.variant.id,
        name: i.variant.product.name,
        sku: i.variant.sku,
        unit: i.variant.product.unit.shortName,
        quantity: n(i.quantity),
        unitCost: showCost ? n(i.unitCost) : null,
        expectedQty: i.expectedQty == null ? null : n(i.expectedQty),
        countedQty: i.countedQty == null ? null : n(i.countedQty),
      })),
    };
  }

  private async authors(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map<string, string>();
    const ms = await this.prisma.membership.findMany({ where: { id: { in: list } }, select: { id: true, user: { select: { fullName: true, email: true } } } });
    return new Map(ms.map((m) => [m.id, m.user.fullName || m.user.email]));
  }

  async transfer(auth: OrgContext, input: StockTransferInput) {
    await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.id}, 0))::text`;
      const existing = await tx.stockDocument.findFirst({ where: { id: input.id } });
      for (const id of [input.warehouseId, input.targetWarehouseId].sort()) await this.warehouse(auth, tx, id);
      if (existing) {
        const items = await tx.stockDocumentItem.findMany({ where: { documentId: input.id } });
        if (existing.organizationId !== auth.orgId || existing.type !== "TRANSFER" || existing.warehouseId !== input.warehouseId || existing.targetWarehouseId !== input.targetWarehouseId || (existing.comment ?? "") !== (input.comment ?? "") || items.length !== input.items.length || items.some(i => !input.items.some(r => r.variantId === i.variantId && r.quantity === Number(i.quantity)))) throw new AppError("operation_conflict", "Номер документа уже использован.", 409);
        return;
      }
      const ids = input.items.map(i => i.variantId).sort();
      const loaded = new Map<string, Awaited<ReturnType<StockService["load"]>>>();
      for (const id of [input.warehouseId, input.targetWarehouseId].sort()) loaded.set(id, await this.load(auth, tx, id, ids));
      const source = loaded.get(input.warehouseId)!; const target = loaded.get(input.targetWarehouseId)!;
      const totalCost = input.items.reduce((sum, i) => sum + Math.round(i.quantity * (source.balances.get(i.variantId)?.avgCost ?? 0)), 0);
      const doc = await this.newDoc(tx, auth, "TRANSFER", { id: input.id, warehouseId: input.warehouseId, targetWarehouseId: input.targetWarehouseId, totalCost: BigInt(totalCost), comment: input.comment });
      for (const item of input.items) {
        source.checkQty(item.variantId, item.quantity);
        const s = source.balances.get(item.variantId)!; const t = target.balances.get(item.variantId)!;
        if (s.qty < item.quantity) throw new AppError("not_enough_stock", "На исходном складе недостаточно товара.", 422);
        const base = Math.max(t.qty, 0); const avg = Math.round((base * t.avgCost + item.quantity * s.avgCost) / (base + item.quantity));
        await this.setBalance(tx, auth.orgId, input.warehouseId, item.variantId, round3(s.qty - item.quantity), s.avgCost);
        await this.setBalance(tx, auth.orgId, input.targetWarehouseId, item.variantId, round3(t.qty + item.quantity), avg);
        await tx.stockDocumentItem.create({ data: { organizationId: auth.orgId, documentId: doc.id, variantId: item.variantId, quantity: item.quantity, unitCost: BigInt(s.avgCost) } });
        const shared = { variantId: item.variantId, unitCost: s.avgCost, docId: doc.id, at: new Date() };
        await this.movement(tx, auth, { ...shared, warehouseId: input.warehouseId, type: "TRANSFER_OUT", qty: -item.quantity });
        await this.movement(tx, auth, { ...shared, warehouseId: input.targetWarehouseId, type: "TRANSFER_IN", qty: item.quantity });
      }
      await this.audit.log(auth, "stock.transfer", { type: "StockDocument", id: doc.id }, { number: doc.number, totalCost }, tx);
    }, { timeout: 30_000 });
    return this.document(auth, input.id);
  }
}
