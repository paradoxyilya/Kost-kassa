import { Body, Controller, Get, Post, Query } from "@nestjs/common";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { MoneyAccountDto, MoneyCategoryDto, MoneyListDto, MoneyOperationDto } from "../../common/dto";
import { MoneyService } from "./money.service";
@Controller("money")
export class MoneyController {
  constructor(private readonly service: MoneyService) {}
  @Get("accounts") @RequirePermission("money.view") accounts(@Auth() a: OrgContext) { return this.service.accounts(a); }
  @Get("categories") @RequirePermission("money.view") categories(@Auth() a: OrgContext) { return this.service.categories(a); }
  @Get("transactions") @RequirePermission("money.view") list(@Auth() a: OrgContext, @Query() q: MoneyListDto) { return this.service.list(a, q); }
  @Get("cashflow") @RequirePermission("money.view") cashflow(@Auth() a: OrgContext, @Query() q: MoneyListDto) { return this.service.cashflow(a, q); }
  @Post("accounts") @RequirePermission("money.manage") createAccount(@Auth() a: OrgContext, @Body() b: MoneyAccountDto) { return this.service.createAccount(a, b); }
  @Post("categories") @RequirePermission("money.manage") createCategory(@Auth() a: OrgContext, @Body() b: MoneyCategoryDto) { return this.service.createCategory(a, b); }
  @Post("transactions") @RequirePermission("money.manage") post(@Auth() a: OrgContext, @Body() b: MoneyOperationDto) { return this.service.post(a, b); }
}
