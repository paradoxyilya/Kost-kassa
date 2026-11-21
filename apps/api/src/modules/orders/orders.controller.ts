import { Body, Controller, Get, Optional, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { WebhooksService } from "../integrations/webhooks.service";
import { Prisma } from "@prisma/client";
import { Auth, can, OrgContext, RequirePermission } from "../../common/auth-context";
import { ServiceOrderDto, OrderStatusDto, OrderPrepayDto, OrderIssueDto } from "../../common/dto";
import { PrismaService } from "../../infra/prisma.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { nextNumber, PosService } from "../pos/pos.service";
@Controller("orders")
export class OrdersController {
  constructor(private readonly db: PrismaService, private readonly plans: PlanLimitsService, private readonly audit: AuditService, private readonly pos: PosService, @Optional() private readonly hooks?: WebhooksService) {}
  private scope(a: OrgContext) { return { organizationId: a.orgId, deletedAt: null, ...(!a.allBranches ? { branchId: { in: a.branchIds } } : {}), ...(!can(a, "orders.view_all") ? { OR: [{ assigneeId: a.membershipId }, { createdById: a.membershipId }] } : {}) }; }
  private async get(a: OrgContext, id: string, tx: Prisma.TransactionClient = this.db) {
    await this.plans.assertFeature(a.orgId, "serviceOrders");
    const row = await tx.serviceOrder.findFirst({ where: { id, ...this.scope(a) }, include: { items: true, customer: { select: { fullName: true } }, assignee: { select: { user: { select: { fullName: true } } } }, events: { orderBy: { createdAt: "asc" } }, sales: { select: { id: true, number: true } } } });
    if (!row) throw notFound("Заказ"); return row;
  }
  @Get() @RequirePermission("orders.view")
  async list(@Auth() a: OrgContext) { await this.plans.assertFeature(a.orgId, "serviceOrders"); return this.db.serviceOrder.findMany({ where: this.scope(a), include: { customer: { select: { fullName: true } } }, orderBy: { createdAt: "desc" }, take: 200 }); }
  @Get(":id") @RequirePermission("orders.view")
  detail(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) { return this.get(a,id); }
  @Post() @RequirePermission("orders.manage")
  async create(@Auth() a: OrgContext, @Body() b: ServiceOrderDto) {
    await this.plans.assertFeature(a.orgId, "serviceOrders");
    return this.db.$transaction(async tx => {
      const wh = await tx.warehouse.findFirst({ where: { id: b.warehouseId, organizationId: a.orgId, deletedAt: null, ...(!a.allBranches ? { branchId: { in: a.branchIds } } : {}) } });
      if (!wh) throw notFound("Склад");
      if (!await tx.customer.findFirst({ where: { id: b.customerId, organizationId: a.orgId, deletedAt: null } })) throw notFound("Клиент");
      if (b.assigneeId && !await tx.membership.findFirst({ where: { id: b.assigneeId, organizationId: a.orgId, deletedAt: null, OR: [{ allBranches: true }, { branches: { some: { branchId: wh.branchId } } }] } })) throw notFound("Исполнитель филиала");
      const products = await tx.productVariant.findMany({ where: { id: { in: b.items.map(i => i.variantId) }, organizationId: a.orgId, deletedAt: null, product: { deletedAt: null } }, include: { product: { include: { unit: true } } } });
      if (products.length !== b.items.length) throw notFound("Товар или работа");
      const items = b.items.map(i => { const p = products.find(p => p.id === i.variantId)!; if (!p.product.unit.isFractional && !Number.isInteger(i.quantity)) throw new AppError("quantity", "Для штучного товара укажите целое количество."); return { organizationId: a.orgId, variantId: p.id, name: p.product.name, kind: p.product.type === "GOOD" ? "PART" as const : "WORK" as const, quantity: i.quantity, price: p.price, total: BigInt(Math.round(Number(p.price) * i.quantity)) }; });
      const row = await tx.serviceOrder.create({ data: { organizationId: a.orgId, branchId: wh.branchId, warehouseId: wh.id, customerId: b.customerId, assigneeId: b.assigneeId, itemName: b.itemName, problem: b.problem, number: String(await nextNumber(tx,a.orgId,"service_order")).padStart(6,"0"), createdById: a.membershipId, total: items.reduce((s,i) => s+i.total,0n), items: { create: items }, events: { create: { organizationId: a.orgId, toStatus: "NEW", actorId: a.membershipId } } } });
      await this.audit.log(a,"order.create",{ type: "ServiceOrder",id: row.id },{ number: row.number },tx); return row;
    });
  }
  @Patch(":id/status") @RequirePermission("orders.manage")
  status(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: OrderStatusDto) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "ServiceOrder" WHERE id = ${id}::uuid AND "organizationId" = ${a.orgId}::uuid FOR UPDATE`;
      const order = await this.get(a,id,tx);
      if (["ISSUED","CANCELLED"].includes(order.status)) throw new AppError("order_closed","Заказ уже закрыт.",409);
      if (b.status === "CANCELLED" && order.prepaidAmount > 0n) throw new AppError("prepayment_exists","Сначала верните предоплату. Отмена оплаченного заказа недоступна.",409);
      await tx.serviceOrderEvent.create({ data: { organizationId: a.orgId, orderId: id, fromStatus: order.status, toStatus: b.status, actorId: a.membershipId, comment: b.comment } });
      await this.hooks?.emit(a.orgId, "order.status_changed", { orderId: id, number: order.number, from: order.status, to: b.status, comment: b.comment ?? null }, tx);
      await this.audit.log(a,"order.status",{type:"ServiceOrder",id},{status:b.status},tx);
      return tx.serviceOrder.update({ where:{id},data:{status:b.status,completedAt:b.status === "READY" ? new Date() : null} });
    });
  }
  @Post(":id/prepay") @RequirePermission("orders.manage", "money.manage")
  prepay(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: OrderPrepayDto) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "ServiceOrder" WHERE id = ${id}::uuid AND "organizationId" = ${a.orgId}::uuid FOR UPDATE`;
      const order = await this.get(a,id,tx);
      const account = await tx.moneyAccount.findFirst({ where: { id:b.accountId,organizationId:a.orgId,type:"BANK",deletedAt:null,...(!a.allBranches?{branchId:{in:a.branchIds}}:{}) } });
      if (!account) throw notFound("Банковский счёт");
      const existing = await tx.payment.findUnique({where:{id:b.id}});
      if(existing) { if(existing.serviceOrderId !== id || existing.accountId !== b.accountId || Number(existing.amount)!==b.amount) throw new AppError("conflict","Номер оплаты уже использован.",409); return {paid:true}; }
      if (["ISSUED","CANCELLED"].includes(order.status) || order.prepaidAmount + BigInt(b.amount) > order.total) throw new AppError("prepayment","Проверьте статус и сумму предоплаты.",409);
      await tx.payment.create({data:{id:b.id,organizationId:a.orgId,serviceOrderId:id,accountId:account.id,method:"BANK_TRANSFER",amount:BigInt(b.amount)}});
      await tx.moneyAccount.update({where:{id:account.id},data:{balance:{increment:BigInt(b.amount)}}});
      await tx.moneyTransaction.create({data:{organizationId:a.orgId,type:"INCOME",accountId:account.id,amount:BigInt(b.amount),occurredAt:new Date(),sourceType:"order_prepayment",sourceId:b.id,createdById:a.membershipId,comment:`Предоплата заказа № ${order.number}`}});
      await tx.serviceOrder.update({where:{id},data:{prepaidAmount:{increment:BigInt(b.amount)},paidAmount:{increment:BigInt(b.amount)}}});
      await this.audit.log(a,"order.prepay",{type:"ServiceOrder",id},{amount:b.amount},tx); return {paid:true};
    });
  }
  @Post(":id/issue") @RequirePermission("orders.manage", "pos.sale.create")
  async issue(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: OrderIssueDto) {
    const order = await this.get(a,id);
    if(order.status === "ISSUED" && order.sales.some(s => s.id === b.id)) return this.pos.saleView(a,b.id);
    if (await this.db.sale.findUnique({ where: { id: b.id }, select: { id: true } })) throw new AppError("conflict", "Номер чека уже использован.", 409);
    return this.pos.createSale(a,{id:b.id,registerId:b.registerId,items:order.items.map(i=>({variantId:i.variantId!,quantity:Number(i.quantity)})),payments:[{method:b.method,amount:1}],discountPct:0,bonusSpend:0,customerId:order.customerId},id);
  }
}
