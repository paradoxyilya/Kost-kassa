import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { BonusAdjustDto, BonusSettingsDto, CustomerDto, CustomerListDto, UpdateCustomerDto } from "../../common/dto";
import { CustomersService } from "./customers.service";

const uuid = new ParseUUIDPipe();

@ApiTags("Клиенты")
@ApiBearerAuth()
@Controller("customers")
export class CustomersController {
  constructor(private readonly c: CustomersService) {}

  @Get()
  @RequirePermission("crm.customer.view")
  @ApiOperation({ summary: "Клиенты: поиск по имени, телефону (по последним цифрам), карте; сортировка" })
  list(@Auth() auth: OrgContext, @Query() q: CustomerListDto) {
    return this.c.list(auth, q);
  }

  @Get("bonus-settings")
  @RequirePermission("crm.customer.view")
  @ApiOperation({ summary: "Бонусная программа: % начисления и доля чека, которую можно оплатить бонусами" })
  settings(@Auth() auth: OrgContext) {
    return this.c.settings(auth);
  }

  @Put("bonus-settings")
  @RequirePermission("settings.organization.manage")
  @ApiOperation({ summary: "Изменить бонусную программу" })
  updateSettings(@Auth() auth: OrgContext, @Body() dto: BonusSettingsDto) {
    return this.c.updateSettings(auth, dto);
  }

  @Get(":id")
  @RequirePermission("crm.customer.view")
  @ApiOperation({ summary: "Клиент: покупки и история бонусов" })
  get(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    return this.c.get(auth, id);
  }

  @Post()
  @RequirePermission("crm.customer.manage")
  @ApiOperation({ summary: "Новый клиент" })
  create(@Auth() auth: OrgContext, @Body() dto: CustomerDto) {
    return this.c.create(auth, dto);
  }

  @Patch(":id")
  @RequirePermission("crm.customer.manage")
  @ApiOperation({ summary: "Изменить клиента" })
  update(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: UpdateCustomerDto) {
    return this.c.update(auth, id, dto);
  }

  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("crm.customer.manage")
  @ApiOperation({ summary: "Удалить клиента (история продаж сохраняется)" })
  async remove(@Auth() auth: OrgContext, @Param("id", uuid) id: string) {
    await this.c.remove(auth, id);
  }

  @Post(":id/bonus")
  @RequirePermission("crm.customer.manage", "settings.organization.manage")
  @ApiOperation({ summary: "Начислить (+) или списать (−) бонусы вручную с причиной" })
  adjust(@Auth() auth: OrgContext, @Param("id", uuid) id: string, @Body() dto: BonusAdjustDto) {
    return this.c.adjust(auth, id, dto);
  }
}
