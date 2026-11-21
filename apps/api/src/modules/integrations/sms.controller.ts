import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { campaignSchema } from "@kassa/shared";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { CampaignDto, SmsSettingsDto } from "../../common/dto";
import { SmsService } from "./sms.service";

@ApiTags("SMS-рассылки")
@ApiBearerAuth()
@Controller("sms")
export class SmsController {
  constructor(private readonly sms: SmsService) {}

  @Get("settings")
  @RequirePermission("crm.campaign.manage")
  settings(@Auth() a: OrgContext) {
    return this.sms.settings(a);
  }

  @Put("settings")
  @RequirePermission("settings.integration.manage")
  save(@Auth() a: OrgContext, @Body() b: SmsSettingsDto) {
    return this.sms.saveSettings(a, b);
  }

  // сколько человек получит смс с такими условиями
  @Post("preview")
  @RequirePermission("crm.campaign.manage")
  preview(@Auth() a: OrgContext, @Body() b: unknown) {
    return this.sms.preview(a, campaignSchema.shape.audience.parse((b as { audience?: unknown })?.audience ?? {}));
  }

  @Get("campaigns")
  @RequirePermission("crm.campaign.manage")
  list(@Auth() a: OrgContext) {
    return this.sms.list(a);
  }

  @Post("campaigns")
  @RequirePermission("crm.campaign.manage")
  create(@Auth() a: OrgContext, @Body() b: CampaignDto) {
    return this.sms.create(a, b);
  }

  @Post("campaigns/:id/send")
  @RequirePermission("crm.campaign.manage")
  send(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.sms.send(a, id);
  }
}
