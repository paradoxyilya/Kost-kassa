import { Body, Controller, Get, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { ApiOperation, ApiSecurity, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Public } from "../../common/auth-context";
import { ApiCustomerDto, ApiListDto } from "../../common/dto";
import { AppError } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { ApiAuth, ApiKeyGuard, NeedScope, type ApiCaller } from "./api-key.guard";
import { WebhooksService } from "./webhooks.service";

const n = (v: bigint | null | undefined) => (v == null ? null : Number(v));
const page = <T extends { id: string }>(rows: T[], limit: number) => ({ items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null });

// открытый api для интернет-магазинов, 1С и своих скриптов. деньги в тиынах, как везде
@ApiTags("Открытый API v1")
@ApiSecurity("api-key")
@Public()
@UseGuards(ApiKeyGuard)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@Controller("v1")
export class PublicApiController {
  constructor(
    private readonly db: PrismaService,
    private readonly hooks: WebhooksService,
  ) {}

  @Get("products")
  @NeedScope("products:read")
  @ApiOperation({ summary: "Товары: цена, штрихкод, остаток по всем складам" })
  async products(@ApiAuth() c: ApiCaller, @Query() q: ApiListDto) {
    const rows = await this.db.productVariant.findMany({
      where: { organizationId: c.orgId, deletedAt: null, product: { deletedAt: null, ...(q.q ? { name: { contains: q.q, mode: "insensitive" } } : {}) } },
      orderBy: { id: "asc" },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { id: true, sku: true, price: true, barcodes: { select: { code: true } }, balances: { select: { quantity: true } }, product: { select: { name: true, ntin: true, category: { select: { name: true } }, unit: { select: { shortName: true } } } } },
    });
    return page(
      rows.map((v) => ({ id: v.id, name: v.product.name, sku: v.sku, barcodes: v.barcodes.map((b) => b.code), ntin: v.product.ntin, category: v.product.category?.name ?? null, unit: v.product.unit.shortName, price: n(v.price), stock: v.balances.reduce((s, b) => s + Number(b.quantity), 0) })),
      q.limit,
    );
  }

  @Get("stock")
  @NeedScope("stock:read")
  @ApiOperation({ summary: "Остатки по складам" })
  async stock(@ApiAuth() c: ApiCaller, @Query() q: ApiListDto) {
    // у остатка нет своего id, листаем по товарам
    const rows = await this.db.productVariant.findMany({
      where: { organizationId: c.orgId, deletedAt: null, product: { deletedAt: null } },
      orderBy: { id: "asc" },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { id: true, sku: true, product: { select: { name: true } }, balances: { select: { quantity: true, warehouse: { select: { id: true, name: true } } } } },
    });
    return page(rows.map((v) => ({ id: v.id, name: v.product.name, sku: v.sku, warehouses: v.balances.map((b) => ({ ...b.warehouse, quantity: Number(b.quantity) })) })), q.limit);
  }

  @Get("sales")
  @NeedScope("sales:read")
  @ApiOperation({ summary: "Чеки продаж и возвратов за период (from/to в ISO)" })
  async sales(@ApiAuth() c: ApiCaller, @Query() q: ApiListDto) {
    const rows = await this.db.sale.findMany({
      where: { organizationId: c.orgId, deletedAt: null, status: "COMPLETED", completedAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } },
      orderBy: { id: "asc" },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { id: true, number: true, type: true, total: true, discountTotal: true, completedAt: true, customerId: true, branchId: true, items: { select: { variantId: true, name: true, quantity: true, price: true, total: true } }, payments: { select: { method: true, amount: true } } },
    });
    return page(
      rows.map((s) => ({ ...s, total: n(s.total), discountTotal: n(s.discountTotal), items: s.items.map((i) => ({ productId: i.variantId, name: i.name, quantity: Number(i.quantity), price: n(i.price), total: n(i.total) })), payments: s.payments.map((p) => ({ method: p.method, amount: n(p.amount) })) })),
      q.limit,
    );
  }

  @Get("customers")
  @NeedScope("customers:read")
  @ApiOperation({ summary: "Клиенты и их бонусы" })
  async customers(@ApiAuth() c: ApiCaller, @Query() q: ApiListDto) {
    const rows = await this.db.customer.findMany({
      where: { organizationId: c.orgId, deletedAt: null, ...(q.q ? { OR: [{ fullName: { contains: q.q, mode: "insensitive" } }, { phone: { contains: q.q } }] } : {}) },
      orderBy: { id: "asc" },
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      select: { id: true, fullName: true, phone: true, email: true, bonusBalance: true, totalSpent: true, purchasesCount: true, lastPurchaseAt: true, marketingConsent: true },
    });
    return page(rows.map((r) => ({ ...r, bonusBalance: n(r.bonusBalance), totalSpent: n(r.totalSpent) })), q.limit);
  }

  @Post("customers")
  @NeedScope("customers:write")
  @ApiOperation({ summary: "Добавить клиента (например, из интернет-магазина). Если телефон уже есть - вернём существующего" })
  async addCustomer(@ApiAuth() c: ApiCaller, @Body() b: ApiCustomerDto) {
    if (b.phone) {
      const found = await this.db.customer.findFirst({ where: { organizationId: c.orgId, phone: b.phone, deletedAt: null }, select: { id: true, fullName: true, phone: true } });
      if (found) return { ...found, created: false };
    }
    try {
      return await this.db.$transaction(async (tx) => {
        const row = await tx.customer.create({ data: { organizationId: c.orgId, fullName: b.fullName, phone: b.phone ?? null, email: b.email ?? null, marketingConsent: b.marketingConsent }, select: { id: true, fullName: true, phone: true } });
        await this.hooks.emit(c.orgId, "customer.created", row, tx);
        return { ...row, created: true };
      });
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw new AppError("phone_taken", "Этот телефон уже у удалённого клиента", HttpStatus.CONFLICT);
      throw e;
    }
  }
}
