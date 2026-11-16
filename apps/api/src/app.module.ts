import { Controller, Get, Module, NotFoundException } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, APP_PIPE } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { ZodValidationPipe } from "nestjs-zod";
import { env } from "./config/env";
import { Public } from "./common/auth-context";
import { AuthGuard } from "./common/auth.guard";
import { AllExceptionsFilter } from "./common/errors";
import { InfraModule } from "./infra/infra.module";
import { MailService } from "./infra/mail/mail.service";
import { PrismaService } from "./infra/prisma.service";
import { AuditController } from "./modules/audit/audit.controller";
import { AuthController } from "./modules/auth/auth.controller";
import { AuthService } from "./modules/auth/auth.service";
import { TokensService } from "./modules/auth/tokens.service";
import { BillingController } from "./modules/billing/billing.controller";
import { BranchesController } from "./modules/branches/branches.controller";
import { OrganizationsController } from "./modules/organizations/organizations.controller";
import { OrganizationsService } from "./modules/organizations/organizations.service";
import { RolesController } from "./modules/roles/roles.controller";
import { StaffController } from "./modules/staff/staff.controller";

@Controller()
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get("health")
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: "ok" };
  }
}

/** Тестовый почтовый ящик для демонстраций. Вне режима DEV_MAILBOX отвечает 404. */
@Controller("dev/mail")
class DevMailController {
  constructor(private readonly mail: MailService) {}

  @Public()
  @Get()
  list() {
    if (!this.mail.devMailboxEnabled) throw new NotFoundException();
    return this.mail.devMailbox;
  }
}

@Module({
  imports: [InfraModule, ThrottlerModule.forRoot({ throttlers: [{ name: "default", ttl: 60_000, limit: 240 }], skipIf: () => env().NODE_ENV === "test" })],
  controllers: [HealthController, DevMailController, AuthController, OrganizationsController, BranchesController, RolesController, StaffController, AuditController, BillingController],
  providers: [
    AuthService,
    TokensService,
    OrganizationsService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
