import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { DashboardDto } from "../../common/dto";
import { ReportsService } from "./reports.service";
import { SalesReportService } from "./sales-report.service";
import { SalesReportDto } from "../../common/dto";

@ApiTags("Отчёты")
@ApiBearerAuth()
@Controller("reports")
export class ReportsController {
  constructor(private readonly reports: ReportsService, private readonly salesReports: SalesReportService) {}
  @Get("sales") @RequirePermission("reports.sales.view")
  sales(@Auth() a: OrgContext, @Query() q: SalesReportDto) { return this.salesReports.report(a, q); }
  @Get("sales/export") @RequirePermission("reports.sales.view", "reports.export")
  export(@Auth() a: OrgContext, @Query() q: SalesReportDto) { return this.salesReports.csv(a, q); }

  @Get("dashboard")
  @RequirePermission("reports.sales.view")
  @ApiOperation({ summary: "Обзор: выручка, чеки, средний чек, маржа, топ товаров, оплаты, сотрудники — за сегодня, неделю или месяц" })
  dashboard(@Auth() auth: OrgContext, @Query() q: DashboardDto) {
    return this.reports.dashboard(auth, q);
  }
}
