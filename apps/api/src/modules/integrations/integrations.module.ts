import { Module } from "@nestjs/common";
import { ApiKeyGuard } from "./api-key.guard";
import { IntegrationsController } from "./integrations.controller";
import { PublicApiController } from "./public-api.controller";
import { SmsController } from "./sms.controller";
import { SmsService } from "./sms.service";
import { TelephonyController } from "./telephony.controller";
import { WebhooksService } from "./webhooks.service";

// открытый api, вебхуки, смс и телефония. prisma, крипта, тарифы и аудит - из глобального InfraModule
@Module({
  controllers: [IntegrationsController, PublicApiController, SmsController, TelephonyController],
  providers: [WebhooksService, SmsService, ApiKeyGuard],
  exports: [WebhooksService],
})
export class IntegrationsModule {}
