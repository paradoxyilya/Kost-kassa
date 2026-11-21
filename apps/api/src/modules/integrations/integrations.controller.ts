import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Auth, OrgContext, RequirePermission } from "../../common/auth-context";
import { ApiKeyCreateDto, WebhookDto } from "../../common/dto";
import { AuditService } from "../../common/audit.service";
import { notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { CryptoService } from "../../infra/crypto.service";
import { PrismaService } from "../../infra/prisma.service";
import { API_KEY_PREFIX } from "./api-key.guard";
import { WebhooksService } from "./webhooks.service";

// ключи api и вебхуки компании. сами ключ и секрет показываем один раз при создании
@ApiTags("Интеграции")
@ApiBearerAuth()
@Controller("integrations")
export class IntegrationsController {
  constructor(
    private readonly db: PrismaService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
    private readonly audit: AuditService,
    private readonly hooks: WebhooksService,
  ) {}

  @Get("api-keys")
  @RequirePermission("settings.integration.manage")
  async keys(@Auth() a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "publicApi");
    return this.db.apiKey.findMany({ where: { organizationId: a.orgId, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, keyPrefix: true, scopes: true, lastUsedAt: true, createdAt: true } });
  }

  @Post("api-keys")
  @RequirePermission("settings.integration.manage")
  async createKey(@Auth() a: OrgContext, @Body() b: ApiKeyCreateDto) {
    await this.plans.assertFeature(a.orgId, "publicApi");
    const key = API_KEY_PREFIX + this.crypto.randomToken(24);
    const row = await this.db.apiKey.create({ data: { organizationId: a.orgId, name: b.name, scopes: b.scopes, keyPrefix: key.slice(0, 12), keyHash: this.crypto.hmac(key), createdById: a.membershipId }, select: { id: true, name: true, keyPrefix: true, scopes: true, createdAt: true } });
    await this.audit.log(a, "api_key.create", { type: "ApiKey", id: row.id }, { name: b.name, scopes: b.scopes });
    return { ...row, key };
  }

  @Delete("api-keys/:id")
  @HttpCode(204)
  @RequirePermission("settings.integration.manage")
  async revokeKey(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const { count } = await this.db.apiKey.updateMany({ where: { id, organizationId: a.orgId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!count) throw notFound("Ключ");
    await this.audit.log(a, "api_key.revoke", { type: "ApiKey", id });
  }

  @Get("webhooks")
  @RequirePermission("settings.integration.manage")
  async webhooks(@Auth() a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "publicApi");
    const rows = await this.db.webhookEndpoint.findMany({ where: { organizationId: a.orgId }, orderBy: { createdAt: "desc" }, select: { id: true, url: true, events: true, isActive: true, createdAt: true, deliveries: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, responseCode: true, createdAt: true } } } });
    return rows.map(({ deliveries, ...r }) => ({ ...r, last: deliveries[0] ?? null }));
  }

  @Post("webhooks")
  @RequirePermission("settings.integration.manage")
  async createWebhook(@Auth() a: OrgContext, @Body() b: WebhookDto) {
    await this.plans.assertFeature(a.orgId, "publicApi");
    const secret = "whsec_" + this.crypto.randomToken(24);
    const row = await this.db.webhookEndpoint.create({ data: { organizationId: a.orgId, url: b.url, events: b.events, isActive: b.isActive, secret: this.crypto.encrypt(secret) }, select: { id: true, url: true, events: true, isActive: true } });
    await this.audit.log(a, "webhook.create", { type: "WebhookEndpoint", id: row.id }, { url: b.url, events: b.events });
    return { ...row, secret };
  }

  @Patch("webhooks/:id")
  @RequirePermission("settings.integration.manage")
  async updateWebhook(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string, @Body() b: WebhookDto) {
    const { count } = await this.db.webhookEndpoint.updateMany({ where: { id, organizationId: a.orgId }, data: { url: b.url, events: b.events, isActive: b.isActive } });
    if (!count) throw notFound("Вебхук");
    await this.audit.log(a, "webhook.update", { type: "WebhookEndpoint", id }, b);
    return { saved: true };
  }

  @Delete("webhooks/:id")
  @HttpCode(204)
  @RequirePermission("settings.integration.manage")
  async deleteWebhook(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const { count } = await this.db.webhookEndpoint.deleteMany({ where: { id, organizationId: a.orgId } });
    if (!count) throw notFound("Вебхук");
    await this.audit.log(a, "webhook.delete", { type: "WebhookEndpoint", id });
  }

  // тестовый пинг: шлём сразу и показываем код ответа, чтобы человек понял работает ли его сервер
  @Post("webhooks/:id/test")
  @RequirePermission("settings.integration.manage")
  async test(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    const ep = await this.db.webhookEndpoint.findFirst({ where: { id, organizationId: a.orgId }, select: { url: true, secret: true } });
    if (!ep) throw notFound("Вебхук");
    const body = JSON.stringify({ event: "ping", createdAt: new Date().toISOString(), data: { message: "Проверка вебхука Kassa" } });
    try {
      const code = await this.hooks.post(ep.url, body, this.crypto.decrypt(ep.secret), "ping");
      return { ok: code >= 200 && code < 300, code };
    } catch (e) {
      return { ok: false, code: 0, error: (e as Error).message === "private address" ? "Адрес ведёт во внутреннюю сеть, туда слать нельзя" : "Сервер не ответил" };
    }
  }

  @Get("webhooks/:id/deliveries")
  @RequirePermission("settings.integration.manage")
  async deliveries(@Auth() a: OrgContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.db.webhookDelivery.findMany({ where: { endpointId: id, organizationId: a.orgId }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, event: true, status: true, attempts: true, responseCode: true, createdAt: true } });
  }
}
