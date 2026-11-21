import { HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { CampaignInput, SmsSettingsInput } from "@kassa/shared";
import { smsParts } from "@kassa/shared";
import type { OrgContext } from "../../common/auth-context";
import { AuditService } from "../../common/audit.service";
import { AppError, notFound } from "../../common/errors";
import { PlanLimitsService } from "../../common/plan-limits.service";
import { env } from "../../config/env";
import { CryptoService } from "../../infra/crypto.service";
import { PrismaService } from "../../infra/prisma.service";

type SmsConfig = { apiKey?: string; sender?: string };
type Audience = CampaignInput["audience"];

// провайдер смс. test - ничего не шлёт, просто отмечает отправленным (чтобы погонять без денег)
async function sendVia(provider: string, cfg: SmsConfig, phone: string, text: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (provider === "test") return { ok: true, id: `test-${Date.now()}` };
  if (provider === "mobizon") {
    // https://mobizon.kz/help/api-docs/message - sendsmsmessage, номер без плюса
    const qs = new URLSearchParams({ output: "json", api: "v1", apiKey: cfg.apiKey ?? "", recipient: phone.replace(/\D/g, ""), text, ...(cfg.sender ? { from: cfg.sender } : {}) });
    const res = await fetch(`https://api.mobizon.kz/service/message/sendsmsmessage?${qs}`, { signal: AbortSignal.timeout(15_000) });
    const body = (await res.json().catch(() => null)) as { code?: number; message?: string; data?: { messageId?: string } } | null;
    if (body?.code === 0) return { ok: true, id: String(body.data?.messageId ?? "") };
    return { ok: false, error: body?.message || `HTTP ${res.status}` };
  }
  return { ok: false, error: "неизвестный провайдер" };
}

@Injectable()
export class SmsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Sms");
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: PrismaService,
    private readonly crypto: CryptoService,
    private readonly plans: PlanLimitsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    if (env().NODE_ENV !== "test") this.timer = setInterval(() => void this.flush(), 5_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async integration(orgId: string) {
    const row = await this.db.integration.findFirst({ where: { organizationId: orgId, kind: "SMS", isActive: true }, orderBy: { updatedAt: "desc" } });
    if (!row) return null;
    const cfg = row.config as { apiKey?: string; sender?: string };
    return { provider: row.provider, cfg: { sender: cfg.sender, apiKey: cfg.apiKey ? this.crypto.decrypt(cfg.apiKey) : undefined } as SmsConfig };
  }

  async settings(a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const i = await this.integration(a.orgId);
    return { provider: i?.provider ?? null, sender: i?.cfg.sender ?? null, hasKey: !!i?.cfg.apiKey };
  }

  async saveSettings(a: OrgContext, b: SmsSettingsInput) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const old = await this.integration(a.orgId);
    // ключ можно не вводить заново, если провайдер тот же
    const apiKey = b.apiKey || (old?.provider === b.provider ? old.cfg.apiKey : undefined);
    if (b.provider !== "test" && !apiKey) throw new AppError("validation", "Вставьте API-ключ", HttpStatus.BAD_REQUEST, { fields: { apiKey: "Вставьте API-ключ" } });
    const config = { sender: b.sender || undefined, apiKey: apiKey ? this.crypto.encrypt(apiKey) : undefined };
    await this.db.$transaction([
      this.db.integration.updateMany({ where: { organizationId: a.orgId, kind: "SMS" }, data: { isActive: false } }),
      this.db.integration.upsert({ where: { organizationId_kind_provider: { organizationId: a.orgId, kind: "SMS", provider: b.provider } }, create: { organizationId: a.orgId, kind: "SMS", provider: b.provider, config }, update: { config, isActive: true } }),
    ]);
    await this.audit.log(a, "sms.settings", { type: "Integration" }, { provider: b.provider, sender: b.sender ?? null });
    return this.settings(a);
  }

  // кто попадёт в рассылку: только с телефоном и согласием на рекламу (закон о рекламе и о перс. данных)
  private where(orgId: string, au: Audience): Prisma.CustomerWhereInput {
    return {
      organizationId: orgId,
      deletedAt: null,
      marketingConsent: true,
      phone: { not: null },
      ...(au.lastPurchaseBeforeDays ? { OR: [{ lastPurchaseAt: null }, { lastPurchaseAt: { lt: new Date(Date.now() - au.lastPurchaseBeforeDays * 86_400_000) } }] } : {}),
      ...(au.minSpent ? { totalSpent: { gte: BigInt(au.minSpent) } } : {}),
      ...(au.tag ? { tags: { has: au.tag } } : {}),
    };
  }

  async preview(a: OrgContext, au: Audience) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const [recipients, withoutConsent] = await Promise.all([this.db.customer.count({ where: this.where(a.orgId, au) }), this.db.customer.count({ where: { organizationId: a.orgId, deletedAt: null, marketingConsent: false, phone: { not: null } } })]);
    return { recipients, withoutConsent };
  }

  async list(a: OrgContext) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const rows = await this.db.campaign.findMany({ where: { organizationId: a.orgId }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, name: true, text: true, status: true, recipientCount: true, sentAt: true, createdAt: true } });
    const stats = await this.db.message.groupBy({ by: ["campaignId", "status"], where: { organizationId: a.orgId, campaignId: { in: rows.map((r) => r.id) } }, _count: true });
    return rows.map((r) => ({ ...r, parts: smsParts(r.text), stats: Object.fromEntries(stats.filter((s) => s.campaignId === r.id).map((s) => [s.status, s._count])) }));
  }

  async create(a: OrgContext, b: CampaignInput) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const recipients = await this.db.customer.count({ where: this.where(a.orgId, b.audience) });
    const segment = await this.db.segment.create({ data: { organizationId: a.orgId, name: b.name, filter: b.audience }, select: { id: true } });
    const row = await this.db.campaign.create({ data: { organizationId: a.orgId, segmentId: segment.id, name: b.name, text: b.text, recipientCount: recipients, createdById: a.membershipId }, select: { id: true } });
    await this.audit.log(a, "sms.campaign.create", { type: "Campaign", id: row.id }, { name: b.name, recipients });
    return { id: row.id, recipients };
  }

  // запуск: ставим сообщения в очередь, дальше их шлёт таймер
  async send(a: OrgContext, id: string) {
    await this.plans.assertFeature(a.orgId, "smsCampaigns");
    const integ = await this.integration(a.orgId);
    if (!integ) throw new AppError("sms_not_configured", "Сначала подключите смс-провайдера в Настройки -> Интеграции", HttpStatus.BAD_REQUEST);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Campaign" WHERE id = ${id}::uuid FOR UPDATE`;
      const c = await tx.campaign.findFirst({ where: { id, organizationId: a.orgId }, include: { segment: true } });
      if (!c) throw notFound("Рассылка");
      if (c.status !== "DRAFT") throw new AppError("campaign_sent", "Эта рассылка уже запущена", HttpStatus.CONFLICT);
      const people = await tx.customer.findMany({ where: this.where(a.orgId, (c.segment?.filter ?? {}) as Audience), select: { id: true, phone: true } });
      if (!people.length) throw new AppError("no_recipients", "Нет получателей: нужны клиенты с телефоном и согласием на рассылку", HttpStatus.BAD_REQUEST);
      await tx.message.createMany({ data: people.map((p) => ({ organizationId: a.orgId, campaignId: id, customerId: p.id, channel: "SMS" as const, recipient: p.phone!, text: c.text, provider: integ.provider })) });
      await tx.campaign.update({ where: { id }, data: { status: "SENDING", recipientCount: people.length } });
      await this.audit.log(a, "sms.campaign.send", { type: "Campaign", id }, { recipients: people.length, provider: integ.provider }, tx);
      return { queued: people.length };
    });
  }

  async flush(limit = 30) {
    if (this.running) return;
    this.running = true;
    try {
      const batch = await this.db.message.findMany({ where: { channel: "SMS", status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true, organizationId: true, campaignId: true, recipient: true, text: true } });
      const cache = new Map<string, Awaited<ReturnType<SmsService["integration"]>>>();
      for (const m of batch) {
        if (!cache.has(m.organizationId)) cache.set(m.organizationId, await this.integration(m.organizationId));
        const integ = cache.get(m.organizationId);
        const r = integ ? await sendVia(integ.provider, integ.cfg, m.recipient, m.text).catch((e: Error) => ({ ok: false, error: e.message, id: undefined })) : { ok: false, error: "провайдер отключён", id: undefined };
        await this.db.message.update({ where: { id: m.id }, data: { status: r.ok ? "SENT" : "FAILED", externalId: r.id ?? null, error: r.ok ? null : (r.error ?? "ошибка").slice(0, 300) } });
      }
      // рассылки где очередь кончилась - закрываем
      const ids = [...new Set(batch.map((m) => m.campaignId).filter(Boolean))] as string[];
      for (const id of ids) {
        const left = await this.db.message.count({ where: { campaignId: id, status: "QUEUED" } });
        if (!left) await this.db.campaign.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
      }
    } catch (e) {
      this.log.error(`очередь смс: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
