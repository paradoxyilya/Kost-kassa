import { Body, Controller, Get, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { PLANS } from "@kassa/shared";
import { Auth, InOrganization, OrgContext, Public } from "../../common/auth-context";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { PlanRequestDto } from "../../common/dto";
import { AuditService } from "../../common/audit.service";
import { forbidden } from "../../common/errors";

@ApiTags("Тарифы")
@Controller()
export class BillingController {
  constructor(private readonly plans: PlanLimitsService, private readonly audit: AuditService) {}

  @Post("subscription/checkout") @InOrganization()
  async checkout(@Auth() auth: OrgContext, @Body() body: PlanRequestDto) {
    if (!auth.isOwner) throw forbidden("Выбор тарифа доступен владельцу компании.");
    await this.audit.log(auth,"subscription.checkout_demo",{type:"Organization",id:auth.orgId},{plan:body.plan});
    return { mode:"demo",plan:body.plan,charged:0,activated:false,message:"Тестовый выбор тарифа сохранён в журнале. Деньги не списаны, действующий тариф не изменён." };
  }

  @Public()
  @Get("plans")
  @ApiOperation({ summary: "Публичный список тарифов" })
  list() {
    return PLANS;
  }

  @ApiBearerAuth()
  @InOrganization()
  @Get("subscription")
  @ApiOperation({ summary: "Действующий тариф, лимиты и их использование" })
  async subscription(@Auth() auth: OrgContext) {
    const [effective, usage] = await Promise.all([this.plans.effective(auth.orgId), this.plans.usage(auth.orgId)]);
    const { plan } = effective;
    return {
      plan: plan.code,
      planName: plan.name,
      status: effective.status,
      trialEndsAt: effective.trialEndsAt,
      trialDaysLeft: effective.trialDaysLeft,
      features: plan.features,
      limits: { employees: plan.maxEmployees, registers: plan.maxRegisters, branches: plan.maxBranches },
      usage,
    };
  }
}
