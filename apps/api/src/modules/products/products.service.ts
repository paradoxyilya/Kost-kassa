import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CreateProductInput, UpdateProductInput } from "@kassa/shared";
import { can, type OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, forbidden, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";

const T = 100; // тиын в тенге

/** Образцы для продуктового магазина. Штрихкоды — внутримагазинные (префикс 200), с настоящими товарами не пересекаются. */
const GROCERY: { name: string; category: string; price: number; cost: number; qty: number; min: number; unit?: string }[] = [
  { name: "Вода питьевая негазированная 1 л", category: "Напитки", price: 290, cost: 185, qty: 48, min: 24 },
  { name: "Вода питьевая газированная 0,5 л", category: "Напитки", price: 220, cost: 140, qty: 48, min: 24 },
  { name: "Сок яблочный 1 л", category: "Напитки", price: 720, cost: 510, qty: 12, min: 6 },
  { name: "Чай чёрный, 100 пакетиков", category: "Напитки", price: 1890, cost: 1420, qty: 10, min: 4 },
  { name: "Кофе молотый 250 г", category: "Напитки", price: 2450, cost: 1830, qty: 6, min: 3 },
  { name: "Молоко 3,2 % 1 л", category: "Молочное", price: 560, cost: 430, qty: 20, min: 10 },
  { name: "Айран 1 л", category: "Молочное", price: 490, cost: 360, qty: 15, min: 8 },
  { name: "Сметана 20 % 400 г", category: "Молочное", price: 780, cost: 590, qty: 8, min: 4 },
  { name: "Курт солёный 200 г", category: "Молочное", price: 950, cost: 640, qty: 20, min: 6 },
  { name: "Хлеб пшеничный", category: "Хлеб и выпечка", price: 180, cost: 120, qty: 25, min: 15 },
  { name: "Лепёшка тандырная", category: "Хлеб и выпечка", price: 250, cost: 150, qty: 12, min: 8 },
  { name: "Рис 1 кг", category: "Бакалея", price: 760, cost: 560, qty: 30, min: 10 },
  { name: "Гречка 800 г", category: "Бакалея", price: 640, cost: 470, qty: 20, min: 8 },
  { name: "Сахар 1 кг", category: "Бакалея", price: 520, cost: 430, qty: 25, min: 10 },
  { name: "Масло подсолнечное 1 л", category: "Бакалея", price: 990, cost: 790, qty: 15, min: 6 },
  { name: "Макароны 400 г", category: "Бакалея", price: 380, cost: 260, qty: 30, min: 10 },
  { name: "Чипсы картофельные 150 г", category: "Снеки", price: 690, cost: 480, qty: 20, min: 8 },
  { name: "Шоколад молочный 100 г", category: "Снеки", price: 850, cost: 640, qty: 25, min: 10 },
  { name: "Средство для посуды 500 мл", category: "Для дома", price: 890, cost: 610, qty: 10, min: 4 },
  { name: "Салфетки бумажные, 100 шт", category: "Для дома", price: 320, cost: 190, qty: 20, min: 8 },
];

/** EAN-13 с контрольной цифрой. */
function ean13(base12: string): string {
  const sum = base12.split("").reduce((s, ch, i) => s + Number(ch) * (i % 2 ? 3 : 1), 0);
  return base12 + ((10 - (sum % 10)) % 10);
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(auth: OrgContext, q?: string) {
    const query = q?.trim().slice(0, 100);
    const variants = await this.prisma.productVariant.findMany({
      where: {
        organizationId: auth.orgId,
        deletedAt: null,
        product: { deletedAt: null },
        ...(query ? { OR: [{ product: { name: { contains: query, mode: "insensitive" } } }, { sku: { contains: query, mode: "insensitive" } }, { barcodes: { some: { code: query } } }] } : {}),
      },
      orderBy: { product: { name: "asc" } },
      take: 500,
      select: {
        id: true,
        sku: true,
        price: true,
        purchasePrice: true,
        minStock: true,
        barcodes: { select: { code: true }, take: 1 },
        balances: { select: { quantity: true } },
        product: { select: { id: true, name: true, ntin: true, category: { select: { name: true } }, unit: { select: { shortName: true } } } },
      },
    });
    const showCost = can(auth, "stock.cost.view");
    return variants.map((v) => ({
      id: v.id,
      productId: v.product.id,
      name: v.product.name,
      sku: v.sku,
      barcode: v.barcodes[0]?.code ?? "",
      ntin: v.product.ntin,
      category: v.product.category?.name ?? "Без категории",
      unit: v.product.unit.shortName,
      price: Number(v.price),
      cost: showCost ? Number(v.purchasePrice) : null,
      stock: v.balances.reduce((s, b) => s + Number(b.quantity), 0),
      min: v.minStock ? Number(v.minStock) : 0,
    }));
  }

  async create(auth: OrgContext, input: CreateProductInput, tx?: Prisma.TransactionClient) {
    const run = async (db: Prisma.TransactionClient) => {
      const organizationId = auth.orgId;
      if (input.barcode && (await db.barcode.findFirst({ where: { organizationId, code: input.barcode }, select: { id: true } }))) {
        throw new AppError("barcode_taken", `Товар со штрихкодом ${input.barcode} уже есть в номенклатуре`, HttpStatus.CONFLICT, { fields: { barcode: "Такой штрихкод уже заведён" } });
      }
      const unit =
        (await db.unit.findFirst({ where: { organizationId, shortName: input.unit, deletedAt: null } })) ??
        (await db.unit.findFirstOrThrow({ where: { organizationId, shortName: "шт" } }));
      let categoryId: string | null = null;
      if (input.category) {
        const found = await db.category.findFirst({ where: { organizationId, name: input.category, deletedAt: null }, select: { id: true } });
        categoryId = found?.id ?? (await db.category.create({ data: { organizationId, name: input.category } })).id;
      }
      const seq = (await db.productVariant.count({ where: { organizationId } })) + 1001;
      const product = await db.product.create({ data: { organizationId, name: input.name, unitId: unit.id, categoryId, ntin: input.ntin ?? null } });
      const variant = await db.productVariant.create({
        data: {
          organizationId,
          productId: product.id,
          sku: `A-${seq}-${product.id.slice(-4)}`,
          price: BigInt(input.price),
          purchasePrice: BigInt(input.purchasePrice),
          minStock: input.minStock != null ? new Prisma.Decimal(input.minStock) : null,
        },
      });
      if (input.barcode) await db.barcode.create({ data: { organizationId, variantId: variant.id, code: input.barcode } });

      if (input.quantity > 0) {
        // Начальный остаток — без документа прихода; в журнале движений остаётся запись, себестоимость считается от неё.
        const warehouse = await db.warehouse.findFirstOrThrow({ where: { organizationId, deletedAt: null }, orderBy: { createdAt: "asc" } });
        const qty = new Prisma.Decimal(input.quantity);
        await db.stockBalance.create({ data: { organizationId, warehouseId: warehouse.id, variantId: variant.id, quantity: qty, avgCost: BigInt(input.purchasePrice) } });
        await db.stockMovement.create({
          data: {
            organizationId,
            warehouseId: warehouse.id,
            variantId: variant.id,
            type: "RECEIPT",
            quantity: qty,
            unitCost: BigInt(input.purchasePrice),
            totalCost: BigInt(Math.round(input.purchasePrice * input.quantity)),
            sourceType: "initial_balance",
            sourceId: variant.id,
            occurredAt: new Date(),
            createdById: auth.membershipId,
          },
        });
      }
      await this.audit.log(auth, "product.create", { type: "Product", id: product.id }, { name: input.name, price: input.price, barcode: input.barcode ?? null }, db);
      return { id: variant.id, productId: product.id };
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /** Карточка варианта с товаром — только своей компании и не удалённая. */
  private async findVariant(db: Prisma.TransactionClient, auth: OrgContext, id: string) {
    const v = await db.productVariant.findFirst({
      where: { id, organizationId: auth.orgId, deletedAt: null, product: { deletedAt: null } },
      select: {
        id: true,
        price: true,
        purchasePrice: true,
        minStock: true,
        barcodes: { select: { id: true, code: true } },
        balances: { select: { quantity: true } },
        product: { select: { id: true, name: true, ntin: true, category: { select: { name: true } }, unit: { select: { shortName: true } } } },
      },
    });
    if (!v) throw notFound("Товар");
    return v;
  }

  /**
   * Изменение карточки. Цена — только с правом «Менять цены». В проданных чеках остаются прежние название и цена:
   * позиции чека хранят снимок на момент продажи.
   */
  async update(auth: OrgContext, id: string, input: UpdateProductInput) {
    if (input.price !== undefined && !can(auth, "catalog.price.manage")) throw forbidden("Менять цену может сотрудник с правом «Менять цены».");
    return this.prisma.$transaction(async (db) => {
      const v = await this.findVariant(db, auth, id);
      const organizationId = auth.orgId;
      const before = { name: v.product.name, barcode: v.barcodes[0]?.code ?? null, ntin: v.product.ntin, unit: v.product.unit.shortName, category: v.product.category?.name ?? null, price: Number(v.price), purchasePrice: Number(v.purchasePrice), minStock: v.minStock == null ? null : Number(v.minStock) };

      const productData: Prisma.ProductUncheckedUpdateInput = {};
      const variantData: Prisma.ProductVariantUncheckedUpdateInput = {};
      if (input.name !== undefined) productData.name = input.name;
      if (input.ntin !== undefined) productData.ntin = input.ntin;
      if (input.unit !== undefined && input.unit !== before.unit) {
        const unit = await db.unit.findFirst({ where: { organizationId, shortName: input.unit, deletedAt: null } });
        if (!unit) throw new AppError("validation", "Такой единицы нет", HttpStatus.BAD_REQUEST, { fields: { unit: "Выберите единицу из списка" } });
        const stock = v.balances.reduce((s, b) => s + Number(b.quantity), 0);
        if (!unit.isFractional && !Number.isInteger(stock)) throw new AppError("validation", `На складе дробный остаток (${stock}) — в «${unit.shortName}» перевести нельзя. Сначала проведите ревизию.`, HttpStatus.BAD_REQUEST, { fields: { unit: "Остаток дробный" } });
        productData.unitId = unit.id;
      }
      if (input.category !== undefined) {
        if (!input.category) productData.categoryId = null;
        else {
          const found = await db.category.findFirst({ where: { organizationId, name: { equals: input.category, mode: "insensitive" }, deletedAt: null }, select: { id: true } });
          productData.categoryId = found?.id ?? (await db.category.create({ data: { organizationId, name: input.category } })).id;
        }
      }
      if (input.price !== undefined) variantData.price = BigInt(input.price);
      if (input.purchasePrice !== undefined) variantData.purchasePrice = BigInt(input.purchasePrice);
      if (input.minStock !== undefined) variantData.minStock = input.minStock == null ? null : new Prisma.Decimal(input.minStock);

      if (input.barcode !== undefined && input.barcode !== before.barcode) {
        if (input.barcode) {
          const taken = await db.barcode.findFirst({ where: { organizationId, code: input.barcode, variantId: { not: v.id } }, select: { id: true } });
          if (taken) throw new AppError("barcode_taken", `Товар со штрихкодом ${input.barcode} уже есть в номенклатуре`, HttpStatus.CONFLICT, { fields: { barcode: "Такой штрихкод уже заведён" } });
        }
        await db.barcode.deleteMany({ where: { variantId: v.id } });
        if (input.barcode) await db.barcode.create({ data: { organizationId, variantId: v.id, code: input.barcode } });
      }
      if (Object.keys(productData).length) await db.product.update({ where: { id: v.product.id }, data: productData });
      if (Object.keys(variantData).length) await db.productVariant.update({ where: { id: v.id }, data: variantData });

      const after = { ...before, ...Object.fromEntries(Object.entries(input).filter(([, val]) => val !== undefined)) };
      const changed = Object.keys(after).filter((k) => JSON.stringify(after[k as keyof typeof after]) !== JSON.stringify(before[k as keyof typeof before]));
      if (changed.length) {
        await this.audit.log(auth, "product.update", { type: "Product", id: v.product.id }, { before: Object.fromEntries(changed.map((k) => [k, before[k as keyof typeof before]])), after: Object.fromEntries(changed.map((k) => [k, after[k as keyof typeof after]])) }, db);
      }
      return { id: v.id, changed };
    });
  }

  /**
   * Удаление товара (мягкое). Товар с остатком удалить нельзя — сначала списание или ревизия на ноль,
   * иначе деньги в остатке «потеряются». Штрихкод освобождается; история продаж и движений сохраняется.
   */
  async remove(auth: OrgContext, id: string) {
    await this.prisma.$transaction(async (db) => {
      const v = await this.findVariant(db, auth, id);
      const stock = v.balances.reduce((s, b) => s + Number(b.quantity), 0);
      if (stock !== 0) throw new AppError("has_stock", `На складе ${stock} ${v.product.unit.shortName}. Сначала спишите остаток или проведите ревизию на 0 — тогда товар можно удалить.`, HttpStatus.CONFLICT);
      const now = new Date();
      await db.barcode.deleteMany({ where: { variantId: v.id } });
      await db.productVariant.update({ where: { id: v.id }, data: { deletedAt: now, isActive: false } });
      // Карточку удаляем, когда у неё не осталось живых вариантов.
      if (!(await db.productVariant.count({ where: { productId: v.product.id, deletedAt: null } }))) await db.product.update({ where: { id: v.product.id }, data: { deletedAt: now, isActive: false } });
      await this.audit.log(auth, "product.delete", { type: "Product", id: v.product.id }, { name: v.product.name, barcode: v.barcodes[0]?.code ?? null }, db);
    });
  }

  /** Добавляет набор образцов. Повторный вызов не дублирует товары с тем же названием. */
  async addSamples(auth: OrgContext) {
    return this.prisma.$transaction(
      async (tx) => {
        const existing = new Set((await tx.product.findMany({ where: { organizationId: auth.orgId, deletedAt: null }, select: { name: true } })).map((p) => p.name));
        let added = 0;
        for (const [i, s] of GROCERY.entries()) {
          if (existing.has(s.name)) continue;
          const barcode = ean13("200" + auth.orgId.replace(/\D/g, "").slice(-5).padStart(5, "0") + String(i + 1).padStart(4, "0"));
          const taken = await tx.barcode.findFirst({ where: { organizationId: auth.orgId, code: barcode }, select: { id: true } });
          await this.create(auth, { name: s.name, category: s.category, unit: s.unit ?? "шт", price: s.price * T, purchasePrice: s.cost * T, quantity: s.qty, minStock: s.min, barcode: taken ? undefined : barcode }, tx);
          added++;
        }
        return { added, total: GROCERY.length };
      },
      { timeout: 30_000 },
    );
  }
}
