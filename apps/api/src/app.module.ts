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
import { AdminModule } from "./modules/admin/admin.module";
import { AssistantModule } from "./modules/assistant/assistant.module";
import { AuditController } from "./modules/audit/audit.controller";
import { AuthController } from "./modules/auth/auth.controller";
import { AuthService } from "./modules/auth/auth.service";
import { TokensService } from "./modules/auth/tokens.service";
import { BillingController } from "./modules/billing/billing.controller";
import { BranchesController } from "./modules/branches/branches.controller";
import { OrganizationsController } from "./modules/organizations/organizations.controller";
import { OrganizationsService } from "./modules/organizations/organizations.service";
import { CatalogService } from "./modules/products/catalog.service";
import { ProductsController } from "./modules/products/products.controller";
import { ProductsService } from "./modules/products/products.service";
import { OfdService } from "./modules/pos/ofd.service";
import { PosController } from "./modules/pos/pos.controller";
import { PosService } from "./modules/pos/pos.service";
import { ReportsController } from "./modules/reports/reports.controller";
import { ReportsService } from "./modules/reports/reports.service";
import { RolesController } from "./modules/roles/roles.controller";
import { CustomersController } from "./modules/customers/customers.controller";
import { CustomersService } from "./modules/customers/customers.service";
import { PurchasingController } from "./modules/purchasing/purchasing.controller";
import { PurchasingService } from "./modules/purchasing/purchasing.service";
import { StockController } from "./modules/stock/stock.controller";
import { StockService } from "./modules/stock/stock.service";
import { StaffController } from "./modules/staff/staff.controller";
import { MoneyController } from "./modules/money/money.controller";
import { MoneyService } from "./modules/money/money.service";
import { LocationsController } from "./modules/branches/locations.controller";
import { PayrollController } from "./modules/staff/payroll.controller";
import { OrdersController } from "./modules/orders/orders.controller";
import { SalesReportService } from "./modules/reports/sales-report.service";
import { DocumentsController } from "./modules/documents/documents.controller";
import { IntegrationsModule } from "./modules/integrations/integrations.module";
import { EsfController } from "./modules/documents/esf.controller";
import { EsfService } from "./modules/documents/esf.service";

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

// тестовый ящик для показа, без DEV_MAILBOX отдаёт 404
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
  imports: [InfraModule, AdminModule, AssistantModule, IntegrationsModule, ThrottlerModule.forRoot({ throttlers: [{ name: "default", ttl: 60_000, limit: 240 }], skipIf: () => env().NODE_ENV === "test" })],
  controllers: [DocumentsController, EsfController, PayrollController, OrdersController, LocationsController, MoneyController, HealthController, DevMailController, AuthController, OrganizationsController, BranchesController, RolesController, StaffController, AuditController, BillingController, ProductsController, PosController, ReportsController, StockController, PurchasingController, CustomersController],
  providers: [
    EsfService,
    MoneyService,
    SalesReportService,
    AuthService,
    CustomersService,
    PurchasingService,
    StockService,
    PosService,
    OfdService,
    ReportsService,
    TokensService,
    OrganizationsService,
    ProductsService,
    CatalogService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
