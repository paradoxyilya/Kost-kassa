import { Module } from "@nestjs/common";
import { AssistantModule } from "../assistant/assistant.module";
import { AdminAssistantService } from "./admin-assistant.service";
import { AdminAuditService } from "./admin-audit.service";
import { AdminController } from "./admin.controller";
import { AdminOrganizationsService } from "./admin-organizations.service";
import { AdminSystemService } from "./admin-system.service";
import { AdminUsersService } from "./admin-users.service";
import { ReferenceController } from "./reference.controller";

/**
 * Админ-панель платформы (суперадмин). Зависимости — из глобального InfraModule
 * (Prisma, почта, крипто, настройки, тарифы). Гарды — глобальные AuthGuard и ThrottlerGuard из AppModule.
 */
@Module({
  imports: [AssistantModule],
  controllers: [AdminController, ReferenceController],
  providers: [AdminAuditService, AdminOrganizationsService, AdminUsersService, AdminSystemService, AdminAssistantService],
})
export class AdminModule {}
