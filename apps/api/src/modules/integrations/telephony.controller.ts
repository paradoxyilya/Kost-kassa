import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { Auth, OrgContext, Public, RequirePermission } from "../../common/auth-context";
import { CallEventDto, CallListDto } from "../../common/dto";
import { AuditService } from "../../common/audit.service";
import { notFound, unauthorized } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { env } from "../../config/env";
import { CryptoService } from "../../infra/crypto.service";
import { PrismaService } from "../../infra/prisma.service";

// последние 10 цифр - так "+7 707...", "8707..." и "707..." считаются одним номером
const tail = (phone: string) => phone.replace(/\D/g, "").slice(-10);

// ip-телефония: АТС (Binotel, Zadarma, Sipuni и т.п.) шлёт событие о звонке на нашу ссылку с секретным токеном,
// мы пишем звонок в журнал и привязываем к клиенту по номеру
@ApiTags("Телефония")
@Controller("telephony")
export class TelephonyController {
  constructor(
    private readonly db: PrismaService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
    private readonly audit: AuditService,
  ) {}

  private hookUrl(token: string) {
    return `${env().WEB_URL.replace(/\/$/, "")}/api/telephony/hook/${token}`;
  }

  @ApiBearerAuth()
  @Get("settings")
  @RequirePermission("settings.integration.manage")
  async settings(@Auth() a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "telephony");
    const row = await this.db.integration.findFirst({ where: { organizationId: a.orgId, kind: "TELEPHONY", isActive: true } });
    return { enabled: !!row };
  }

  // новая ссылка (старая сразу перестаёт работать). показываем один раз, в базе только хэш токена
  @ApiBearerAuth()
  @Post("settings")
  @RequirePermission("settings.integration.manage")
  async enable(@Auth() a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "telephony");
    const token = this.crypto.randomToken(24);
    const config = { tokenHash: this.crypto.hmac(token) };
    await this.db.integration.upsert({ where: { organizationId_kind_provider: { organizationId: a.orgId, kind: "TELEPHONY", provider: "webhook" } }, create: { organizationId: a.orgId, kind: "TELEPHONY", provider: "webhook", config }, update: { config, isActive: true } });
    await this.audit.log(a, "telephony.enable", { type: "Integration" });
    return { enabled: true, url: this.hookUrl(token) };
  }

  @ApiBearerAuth()
  @Delete("settings")
  @HttpCode(204)
  @RequirePermission("settings.integration.manage")
  async disable(@Auth() a: OrgContext) {
    await this.db.integration.updateMany({ where: { organizationId: a.orgId, kind: "TELEPHONY" }, data: { isActive: false } });
    await this.audit.log(a, "telephony.disable", { type: "Integration" });
  }

  @ApiBearerAuth()
  @Get("calls")
  @RequirePermission("crm.customer.view")
  async calls(@Auth() a: OrgContext, @Query() q: CallListDto) {
    await this.plans.assertFeature(a.orgId, "telephony");
    return this.db.callRecord.findMany({
      where: { organizationId: a.orgId, ...(q.customerId ? { customerId: q.customerId } : {}) },
      orderBy: { startedAt: "desc" },
      take: q.limit,
      select: { id: true, direction: true, fromNumber: true, toNumber: true, status: true, durationSec: true, recordingUrl: true, startedAt: true, customer: { select: { id: true, fullName: true } } },
    });
  }

  // вебхук от АТС. без входа, но с секретным токеном в ссылке
  @Public()
  @Post("hook/:token")
  @HttpCode(200)
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @ApiOperation({ summary: "Событие звонка от АТС: { externalId, direction, from, to, status, durationSec, startedAt?, recordingUrl? }" })
  async hook(@Param("token") token: string, @Body() b: CallEventDto) {
    const integ = await this.db.integration.findFirst({ where: { kind: "TELEPHONY", provider: "webhook", isActive: true, config: { path: ["tokenHash"], equals: this.crypto.hmac(token) } }, select: { organizationId: true } });
    if (!integ) throw unauthorized("Неверная ссылка телефонии");
    await this.plans.assertFeature(integ.organizationId, "telephony");
    const orgId = integ.organizationId;
    const clientPhone = b.direction === "INBOUND" ? b.from : b.to;
    const candidates = await this.db.customer.findMany({ where: { organizationId: orgId, deletedAt: null, phone: { endsWith: tail(clientPhone) } }, select: { id: true }, take: 2 });
    const data = { direction: b.direction, fromNumber: b.from, toNumber: b.to, status: b.status, durationSec: b.durationSec, recordingUrl: b.recordingUrl ?? null, startedAt: b.startedAt ? new Date(b.startedAt) : new Date(), customerId: candidates.length === 1 ? candidates[0]!.id : null };
    // АТС может прислать одно событие несколько раз - обновляем по externalId
    const row = await this.db.callRecord.upsert({ where: { organizationId_externalId: { organizationId: orgId, externalId: b.externalId } }, create: { organizationId: orgId, externalId: b.externalId, ...data }, update: data, select: { id: true, customerId: true } });
    return { ok: true, id: row.id, customerId: row.customerId };
  }

  @ApiBearerAuth()
  @Get("calls/:id")
  @RequirePermission("crm.customer.view")
  async call(@Auth() a: OrgContext, @Param("id") id: string) {
    const row = await this.db.callRecord.findFirst({ where: { id, organizationId: a.orgId } });
    if (!row) throw notFound("Звонок");
    return row;
  }
}
