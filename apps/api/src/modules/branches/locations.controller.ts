import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { WarehouseDto, CashRegisterDto } from "../../common/dto";
import { PrismaService } from "../../infra/prisma.service";
import { AuditService } from "../../common/audit.service";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { AppError, notFound } from "../../common/errors";
@Controller("locations")
export class LocationsController {
  constructor(private readonly db: PrismaService, private readonly audit: AuditService, private readonly plans: PlanLimitsService) {}
  private scope(a: OrgContext) { return { organizationId: a.orgId, deletedAt: null, ...(!a.allBranches ? { branchId: { in: a.branchIds } } : {}) }; }
  private async branch(tx: Prisma.TransactionClient, a: OrgContext, id: string) {
    const b = await tx.branch.findFirst({ where: { id, organizationId: a.orgId, deletedAt: null, isActive: true } });
    if (!b || (!a.allBranches && !a.branchIds.includes(id))) throw notFound("Филиал");
  }
  @Get() @RequirePermission("settings.branch.manage")
  async list(@Auth() a: OrgContext) {
    const [warehouses, registers] = await Promise.all([
      this.db.warehouse.findMany({ where: this.scope(a), orderBy: { createdAt: "asc" } }),
      this.db.cashRegister.findMany({ where: this.scope(a), select: { id: true, name: true, branchId: true, warehouseId: true, registrationNumber: true, serialNumber: true, isActive: true }, orderBy: { createdAt: "asc" } }),
    ]); return { warehouses, registers };
  }
  @Post("warehouses") @RequirePermission("settings.branch.manage")
  createWarehouse(@Auth() a: OrgContext, @Body() b: WarehouseDto) { return this.saveWarehouse(a, b); }
  @Patch("warehouses/:id") @RequirePermission("settings.branch.manage")
  updateWarehouse(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: WarehouseDto) { return this.saveWarehouse(a, b, id); }
  private saveWarehouse(a: OrgContext, b: WarehouseDto, id?: string) {
    return this.db.$transaction(async tx => {
      await this.branch(tx, a, b.branchId);
      if (id) {
        const old = await tx.warehouse.findFirst({ where: { id, ...this.scope(a) } });
        if (!old) throw notFound("Склад");
        if (old.branchId !== b.branchId) throw new AppError("warehouse_branch", "Нельзя менять филиал склада. Создайте новый склад и переместите товар.");
      }
      const row = id ? await tx.warehouse.update({ where: { id }, data: { name: b.name } }) : await tx.warehouse.create({ data: { ...b, organizationId: a.orgId } });
      await this.audit.log(a, id ? "warehouse.update" : "warehouse.create", { type: "Warehouse", id: row.id }, { name: b.name }, tx); return row;
    });
  }
  @Post("registers") @RequirePermission("settings.branch.manage")
  createRegister(@Auth() a: OrgContext, @Body() b: CashRegisterDto) { return this.saveRegister(a, b); }
  @Patch("registers/:id") @RequirePermission("settings.branch.manage")
  updateRegister(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: CashRegisterDto) { return this.saveRegister(a, b, id); }
  private saveRegister(a: OrgContext, b: CashRegisterDto, id?: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${a.orgId}::uuid FOR UPDATE`;
      await this.branch(tx, a, b.branchId);
      if (!await tx.warehouse.findFirst({ where: { id: b.warehouseId, ...this.scope(a), branchId: b.branchId } })) throw notFound("Склад филиала");
      if (id) {
        await tx.$queryRaw`SELECT id FROM "CashRegister" WHERE id = ${id}::uuid AND "organizationId" = ${a.orgId}::uuid FOR UPDATE`;
        const old = await tx.cashRegister.findFirst({ where: { id, ...this.scope(a) } });
        if (!old) throw notFound("Касса");
        if (old.branchId !== b.branchId) throw new AppError("register_branch", "Нельзя переносить кассу в другой филиал.");
        if (await tx.shift.count({ where: { registerId: id, status: "OPEN" } })) throw new AppError("shift_open", "Сначала закройте смену.", 409);
      } else await this.plans.assertCanAdd(a.orgId, "registers");
      const row = id ? await tx.cashRegister.update({ where: { id }, data: b }) : await tx.cashRegister.create({ data: { ...b, organizationId: a.orgId, moneyAccountId: (await tx.moneyAccount.create({ data: { organizationId: a.orgId, branchId: b.branchId, name: b.name, type: "CASH" } })).id } });
      await this.audit.log(a, id ? "register.update" : "register.create", { type: "CashRegister", id: row.id }, { name: b.name }, tx);
      return { id: row.id, name: row.name };
    });
  }
  @Delete("registers/:id") @RequirePermission("settings.branch.manage")
  deleteRegister(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "CashRegister" WHERE id = ${id}::uuid AND "organizationId" = ${a.orgId}::uuid FOR UPDATE`;
      if (!await tx.cashRegister.findFirst({ where: { id, ...this.scope(a) } })) throw notFound("Касса");
      if (await tx.shift.count({ where: { registerId: id, status: "OPEN" } })) throw new AppError("shift_open", "Сначала закройте смену.", 409);
      await tx.cashRegister.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await this.audit.log(a, "register.delete", { type: "CashRegister", id }, {}, tx); return { deleted: true };
    });
  }
  @Delete("warehouses/:id") @RequirePermission("settings.branch.manage")
  deleteWarehouse(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Warehouse" WHERE id = ${id}::uuid AND "organizationId" = ${a.orgId}::uuid FOR UPDATE`;
      if (!await tx.warehouse.findFirst({ where: { id, ...this.scope(a) } })) throw notFound("Склад");
      if (await tx.stockBalance.count({ where: { warehouseId: id, quantity: { not: 0 } } }) || await tx.cashRegister.count({ where: { warehouseId: id, deletedAt: null } }) || await tx.purchaseOrder.count({ where: { warehouseId: id, deletedAt: null } }) || await tx.serviceOrder.count({ where: { warehouseId: id, deletedAt: null } })) throw new AppError("warehouse_in_use", "На складе есть остатки, кассы или заказы. Освободите склад перед удалением.", 409);
      await tx.warehouse.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.log(a, "warehouse.delete", { type: "Warehouse", id }, {}, tx); return { deleted: true };
    });
  }
}
