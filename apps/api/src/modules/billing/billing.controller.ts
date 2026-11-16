import { Controller, Get } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { PLANS } from "@kassa/shared";
import { Auth, InOrganization, OrgContext, Public } from "../../common/auth-context";
import { PlanLimitsService } from "../../common/plan-limits.service";

@ApiTags("Тарифы")
@Controller()
export class BillingController {
  constructor(private readonly plans: PlanLimitsService) {}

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
