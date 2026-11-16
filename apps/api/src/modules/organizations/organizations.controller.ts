import { Body, Controller, Get, Patch, Post, Res } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, AuthContext, InOrganization, OrgContext, RequirePermission } from "../../common/auth-context";
import { CreateOrganizationDto, UpdateOrganizationDto } from "../../common/dto";
import { AuthService } from "../auth/auth.service";
import { OrganizationsService } from "./organizations.service";

@ApiTags("Организация")
@ApiBearerAuth()
@Controller()
export class OrganizationsController {
  constructor(
    private readonly organizations: OrganizationsService,
    private readonly auth: AuthService,
  ) {}

  @Post("organizations")
  @ApiOperation({ summary: "Создать компанию. Возвращает новый access-токен, привязанный к ней" })
  async create(@Auth() auth: AuthContext, @Body() dto: CreateOrganizationDto) {
    const org = await this.organizations.create(auth, dto);
    return this.auth.switchOrganization(auth, org.id);
  }

  @Get("organization")
  @InOrganization()
  get(@Auth() auth: OrgContext) {
    return this.organizations.get(auth);
  }

  @Patch("organization")
  @RequirePermission("settings.organization.manage")
  @ApiOperation({ summary: "Реквизиты, НДС, язык, метод себестоимости" })
  update(@Auth() auth: OrgContext, @Body() dto: UpdateOrganizationDto) {
    return this.organizations.update(auth, dto);
  }
}
