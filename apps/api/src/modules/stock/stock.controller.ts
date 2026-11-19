import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { StockDocListDto, StockInventoryDto, StockReceiptDto, StockWriteOffDto } from "../../common/dto";
import { StockService } from "./stock.service";
import { StockTransferDto } from "../../common/dto";

@ApiTags("Склад")
@ApiBearerAuth()
@Controller("stock")
export class StockController {
  constructor(private readonly stock: StockService) {}
  @Post("transfers")
  @RequirePermission("stock.document.manage")
  transfer(@Auth() auth: OrgContext, @Body() dto: StockTransferDto) { return this.stock.transfer(auth, dto); }

  @Get("warehouses")
  @RequirePermission("stock.balance.view")
  @ApiOperation({ summary: "Склады сотрудника (по его филиалам)" })
  warehouses(@Auth() auth: OrgContext) {
    return this.stock.warehouses(auth);
  }

  @Get("documents")
  @RequirePermission("stock.balance.view")
  @ApiOperation({ summary: "Журнал складских документов: приход, списание, ревизия" })
  list(@Auth() auth: OrgContext, @Query() q: StockDocListDto) {
    return this.stock.list(auth, q);
  }

  @Get("documents/:id")
  @RequirePermission("stock.balance.view")
  @ApiOperation({ summary: "Складской документ с позициями" })
  one(@Auth() auth: OrgContext, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.stock.document(auth, id);
  }

  @Post("receipts")
  @RequirePermission("stock.document.manage")
  @ApiOperation({ summary: "Приход товара (проводится сразу): остаток, средняя себестоимость, закупочная цена" })
  receipt(@Auth() auth: OrgContext, @Body() dto: StockReceiptDto) {
    return this.stock.receipt(auth, dto);
  }

  @Post("write-offs")
  @RequirePermission("stock.document.manage")
  @ApiOperation({ summary: "Списание товара с причиной" })
  writeOff(@Auth() auth: OrgContext, @Body() dto: StockWriteOffDto) {
    return this.stock.writeOff(auth, dto);
  }

  @Post("inventories")
  @RequirePermission("stock.inventory.manage")
  @ApiOperation({ summary: "Ревизия: остаток = посчитанному, разница — излишек или недостача" })
  inventory(@Auth() auth: OrgContext, @Body() dto: StockInventoryDto) {
    return this.stock.inventory(auth, dto);
  }
}
