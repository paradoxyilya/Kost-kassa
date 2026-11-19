import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { PurchaseListDto, PurchaseOrderDto, PurchaseReceiveDto, SupplierDto, SupplierPaymentDto, UpdateSupplierDto } from "../../common/dto";
import { PurchasingService } from "./purchasing.service";

const uuid = new ParseUUIDPipe();

@ApiTags("Закупки")
@ApiBearerAuth()
@Controller("purchasing")
export class PurchasingController {
  constructor(private readonly p: PurchasingService) {}

  @Get("suppliers")
  @RequirePermission("purchasing.view")
  @ApiOperation({ summary: "Поставщики с долгом (balance > 0 — мы должны) и числом открытых заказов" })
  suppliers(@Auth() auth: OrgContext, @Query("q") q?: string) {
    return this.p.suppliers(auth, typeof q === "string" ? q : undefined);
  }

  @Get("suppliers/:id")
  @RequirePermission("purchasing.view")
  @ApiOperation({ summary: "Поставщик: реквизиты, заказы, приходы, оплаты" })
  supplier(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.p.supplier(auth, id);
  }

  @Post("suppliers")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Новый поставщик" })
  createSupplier(@Auth() auth: OrgContext, @Body() dto: SupplierDto) {
    return this.p.createSupplier(auth, dto);
  }

  @Patch("suppliers/:id")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Изменить поставщика" })
  updateSupplier(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: UpdateSupplierDto) {
    return this.p.updateSupplier(auth, id, dto);
  }

  @Delete("suppliers/:id")
  @HttpCode(204)
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Удалить поставщика (без долга и открытых заказов)" })
  async deleteSupplier(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    await this.p.deleteSupplier(auth, id);
  }

  @Post("suppliers/:id/payments")
  @RequirePermission("purchasing.manage", "money.manage")
  @ApiOperation({ summary: "Оплата поставщику с выбранного счёта; с orderId — по заказу" })
  pay(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: SupplierPaymentDto) {
    return this.p.pay(auth, id, dto);
  }

  @Get("accounts")
  @RequirePermission("purchasing.view")
  @ApiOperation({ summary: "Счета для оплаты поставщику" })
  accounts(@Auth() auth: OrgContext) {
    return this.p.accounts(auth);
  }

  @Get("orders")
  @RequirePermission("purchasing.view")
  @ApiOperation({ summary: "Заказы поставщикам: статус (OPEN — все незакрытые), поставщик, поиск" })
  orders(@Auth() auth: OrgContext, @Query() q: PurchaseListDto) {
    return this.p.orders(auth, q);
  }

  @Get("orders/:id")
  @RequirePermission("purchasing.view")
  @ApiOperation({ summary: "Заказ поставщику с позициями и приёмками" })
  order(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.p.order(auth, id);
  }

  @Post("orders")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Новый заказ поставщику (черновик)" })
  createOrder(@Auth() auth: OrgContext, @Body() dto: PurchaseOrderDto) {
    return this.p.createOrder(auth, dto);
  }

  @Put("orders/:id")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Изменить заказ, пока по нему ничего не принято" })
  updateOrder(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: PurchaseOrderDto) {
    return this.p.updateOrder(auth, id, dto);
  }

  @Post("orders/:id/send")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Отметить заказ отправленным поставщику" })
  send(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.p.setStatus(auth, id, "send");
  }

  @Post("orders/:id/cancel")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Отменить заказ (если ничего не принято и не оплачено)" })
  cancel(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.p.setStatus(auth, id, "cancel");
  }

  @Post("orders/:id/close")
  @RequirePermission("purchasing.manage")
  @ApiOperation({ summary: "Закрыть частично принятый заказ — остальное не придёт" })
  close(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.p.setStatus(auth, id, "close");
  }

  @Post("orders/:id/receive")
  @RequirePermission("purchasing.manage", "stock.document.manage")
  @ApiOperation({ summary: "Приёмка товара по заказу: приход на склад, долг перед поставщиком" })
  receive(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: PurchaseReceiveDto) {
    return this.p.receive(auth, id, dto);
  }
}
