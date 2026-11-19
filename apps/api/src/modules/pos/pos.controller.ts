import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, can, InOrganization, OrgContext, RequirePermission } from "../../common/auth-context";
import { CashOperationDto, CloseShiftDto, CreateSaleDto, OpenShiftDto, RefundDto, SalesListDto } from "../../common/dto";
import { forbidden } from "../../common/errors";
import { PosService } from "./pos.service";
import { ReceiptEmailDto } from "../../common/dto";

const uuid = new ParseUUIDPipe({ version: undefined });

/** Журнал чеков видят кассиры (свои чеки) и роли с правом «Видеть чеки других кассиров» (бухгалтер). */
function canSeeSales(auth: OrgContext) {
  if (!can(auth, "pos.sale.create") && !can(auth, "pos.sale.view_all")) throw forbidden();
}

@ApiTags("Касса")
@ApiBearerAuth()
@Controller("pos")
export class PosController {
  constructor(private readonly pos: PosService) {}

  @Get("registers")
  @RequirePermission("pos.sale.create")
  @ApiOperation({ summary: "Кассы сотрудника с открытой сменой и её итогами (X-отчёт)" })
  registers(@Auth() auth: OrgContext) {
    return this.pos.registers(auth);
  }

  @Post("shifts")
  @RequirePermission("pos.shift.manage")
  @ApiOperation({ summary: "Открыть смену" })
  open(@Auth() auth: OrgContext, @Body() dto: OpenShiftDto) {
    return this.pos.openShift(auth, dto);
  }

  @Get("shifts/:id")
  @RequirePermission("pos.sale.create")
  @ApiOperation({ summary: "Смена и её итоги: X-отчёт для открытой, Z-отчёт для закрытой" })
  shift(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.pos.shiftView(auth, id);
  }

  @Post("shifts/:id/close")
  @RequirePermission("pos.shift.manage")
  @ApiOperation({ summary: "Закрыть смену (Z-отчёт)" })
  close(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: CloseShiftDto) {
    return this.pos.closeShift(auth, id, dto);
  }

  @Post("shifts/:id/cash")
  @RequirePermission("pos.cash.manage")
  @ApiOperation({ summary: "Внесение или изъятие наличных" })
  cash(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: CashOperationDto) {
    return this.pos.cashOperation(auth, id, dto);
  }

  @Post("sales")
  @RequirePermission("pos.sale.create")
  @ApiOperation({ summary: "Пробить чек. id чека задаёт касса — повтор запроса не создаёт второй чек" })
  sale(@Auth() auth: OrgContext, @Body() dto: CreateSaleDto) {
    return this.pos.createSale(auth, dto);
  }

  @Get("sales")
  @InOrganization()
  @ApiOperation({ summary: "Журнал чеков: период, тип (продажа / возврат), поиск по номеру или товару, страницы" })
  sales(@Auth() auth: OrgContext, @Query() q: SalesListDto) {
    canSeeSales(auth);
    return this.pos.sales(auth, q);
  }

  @Get("sales/:id")
  @InOrganization()
  @ApiOperation({ summary: "Чек с позициями, оплатами и возвратами" })
  saleById(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    canSeeSales(auth);
    return this.pos.saleView(auth, id);
  }

  @Post("sales/:id/refund")
  @RequirePermission("pos.sale.refund")
  @ApiOperation({ summary: "Возврат по чеку (частичный или полный). id возврата задаёт касса — повтор не задваивает" })
  refund(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: RefundDto) {
    return this.pos.refund(auth, id, dto);
  }

  @Post("sales/:id/email")
  @InOrganization()
  email(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: ReceiptEmailDto) {
    canSeeSales(auth);
    return this.pos.emailReceipt(auth, id, dto.email, dto.locale);
  }
}
