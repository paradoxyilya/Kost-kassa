import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { connect } from "node:net";
import { cpus, freemem, loadavg, totalmem } from "node:os";
import { diff } from "../../common/audit.service";
import type { AdminLogListInput, SystemSettings } from "@kassa/shared";
import { env, RECAPTCHA_TEST_SECRET } from "../../config/env";
import type { AuthContext } from "../../common/auth-context";
import { AppError, notFound } from "../../common/errors";
import { MailService } from "../../infra/mail/mail.service";
import { MemoryLogger } from "../../infra/memory-logger";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";
import { AdminAuditService } from "./admin-audit.service";
import { AdminOrganizationsService } from "./admin-organizations.service";

const DAY = 86_400_000;

function startOfDay(d = new Date()) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** PING по протоколу Redis (RESP) без клиентской библиотеки: только чтобы показать, жив ли сервер. */
function pingRedis(url: string): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  return new Promise((resolve) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return resolve({ ok: false, error: "Неверный REDIS_URL" });
    }
    const started = Date.now();
    const socket = connect({ host: u.hostname, port: Number(u.port || 6379) });
    const done = (r: { ok: boolean; latencyMs?: number; error?: string }) => {
      socket.destroy();
      resolve(r);
    };
    socket.setTimeout(1500, () => done({ ok: false, error: "Нет ответа за 1,5 с" }));
    socket.on("error", (e) => done({ ok: false, error: e.message }));
    socket.on("connect", () => {
      if (u.password) socket.write(`AUTH ${decodeURIComponent(u.password)}\r\n`);
      socket.write("PING\r\n");
    });
    socket.on("data", (buf) => {
      const text = buf.toString();
      if (text.includes("+PONG")) done({ ok: true, latencyMs: Date.now() - started });
      else if (text.startsWith("-")) done({ ok: false, error: text.trim().slice(1) });
    });
  });
}

let lastCpu = { usage: process.cpuUsage(), at: Date.now() };

@Injectable()
export class AdminSystemService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly mail: MailService,
    private readonly audit: AdminAuditService,
    private readonly orgs: AdminOrganizationsService,
  ) {}

  /** Ключевые метрики главной страницы админ-панели. */
  async overview() {
    const today = startOfDay();
    const monthAgo = new Date(today.getTime() - 29 * DAY);
    const [orgsByStatus, orgsToday, usersTotal, usersBlocked, registersActive, openShifts, receiptsToday, fiscalToday, activeOrgsToday, registrations, arr] = await Promise.all([
      this.prisma.organization.groupBy({ by: ["status"], where: { deletedAt: null }, _count: true }),
      this.prisma.organization.count({ where: { deletedAt: null, createdAt: { gte: today } } }),
      this.prisma.user.count({ where: { deletedAt: null } }),
      this.prisma.user.count({ where: { deletedAt: null, blockedAt: { not: null } } }),
      this.prisma.cashRegister.count({ where: { deletedAt: null, isActive: true, organization: { status: { not: "BLOCKED" }, deletedAt: null } } }),
      this.prisma.shift.count({ where: { status: "OPEN" } }),
      this.prisma.sale.aggregate({ where: { status: "COMPLETED", type: "SALE", completedAt: { gte: today } }, _count: true, _sum: { total: true } }),
      this.prisma.fiscalReceipt.groupBy({ by: ["status"], where: { createdAt: { gte: today } }, _count: true }),
      // Компания «активна сегодня», если кто-то из её сотрудников входил или обновлял сессию сегодня.
      this.prisma.session.findMany({ where: { createdAt: { gte: today }, organizationId: { not: null } }, distinct: ["organizationId"], select: { organizationId: true } }),
      this.prisma.$queryRaw<{ day: Date; count: bigint }[]>`SELECT date_trunc('day', "createdAt") AS day, count(*)::bigint AS count FROM "Organization" WHERE "deletedAt" IS NULL AND "createdAt" >= (${monthAgo}::timestamptz AT TIME ZONE 'UTC') GROUP BY 1 ORDER BY 1`,
      this.orgs.arr(),
    ]);
    const byStatus = Object.fromEntries(orgsByStatus.map((r) => [r.status, r._count])) as Record<string, number>;
    const regMap = new Map(registrations.map((r) => [startOfDay(new Date(r.day)).getTime(), Number(r.count)]));
    return {
      organizations: { total: Object.values(byStatus).reduce((s, n) => s + n, 0), active: byStatus.ACTIVE ?? 0, pending: byStatus.PENDING ?? 0, blocked: byStatus.BLOCKED ?? 0, newToday: orgsToday, activeToday: activeOrgsToday.length },
      users: { total: usersTotal, blocked: usersBlocked },
      registers: { active: registersActive, openShifts },
      receipts: {
        today: receiptsToday._count,
        revenueToday: Number(receiptsToday._sum.total ?? 0),
        fiscal: Object.fromEntries(fiscalToday.map((r) => [r.status, r._count])) as Record<string, number>,
      },
      revenue: arr,
      registrations: Array.from({ length: 30 }, (_, i) => {
        const day = new Date(monthAgo.getTime() + i * DAY);
        return { date: day.toISOString().slice(0, 10), count: regMap.get(startOfDay(day).getTime()) ?? 0 };
      }),
      server: this.serverLoad(),
    };
  }

  private serverLoad() {
    const now = Date.now();
    const usage = process.cpuUsage(lastCpu.usage);
    const elapsedMs = Math.max(now - lastCpu.at, 1);
    lastCpu = { usage: process.cpuUsage(), at: now };
    const mem = process.memoryUsage();
    return {
      cpuPercent: Math.min(100, Math.round(((usage.user + usage.system) / 1000 / elapsedMs / cpus().length) * 1000) / 10),
      loadAvg: loadavg(),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal, systemFree: freemem(), systemTotal: totalmem() },
      uptimeSec: Math.round(process.uptime()),
      node: process.version,
      pid: process.pid,
    };
  }

  /** Состояние зависимостей: база, Redis, очереди, почта. */
  async health() {
    const dbStarted = Date.now();
    let db: { ok: boolean; latencyMs?: number; error?: string };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = { ok: true, latencyMs: Date.now() - dbStarted };
    } catch (e) {
      db = { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "ошибка" };
    }
    const redisUrl = env().REDIS_URL;
    const redis = redisUrl ? { configured: true, ...(await pingRedis(redisUrl)) } : { configured: false, ok: false, error: "REDIS_URL не задан" };
    const smtp = (() => {
      const url = env().SMTP_URL;
      if (!url) return { configured: false, host: null, port: null, user: null };
      try {
        const u = new URL(url);
        const user = decodeURIComponent(u.username);
        return { configured: true, host: u.hostname, port: Number(u.port) || (u.protocol === "smtps:" ? 465 : 25), secure: u.protocol === "smtps:", user: user ? user.replace(/^(.{2}).*(@.*)$/, "$1•••$2") : null };
      } catch {
        return { configured: true, host: "неверный SMTP_URL", port: null, user: null };
      }
    })();
    return {
      db,
      redis,
      // Очереди BullMQ появятся вместе с фискализацией и рассылками (этапы 4 и 6); сейчас фоновых задач нет.
      queues: [] as { name: string; waiting: number; active: number; failed: number }[],
      queuesNote: "Очереди BullMQ ещё не подключены: фоновые задачи (отправка чеков в ОФД, SMS) появятся на этапах 4 и 6.",
      smtp: { ...smtp, from: env().MAIL_FROM, devMailbox: env().DEV_MAILBOX === "true" },
      captcha: { version: env().RECAPTCHA_VERSION, testKeys: env().RECAPTCHA_SECRET_KEY === RECAPTCHA_TEST_SECRET },
      nationalCatalog: { url: env().NATIONAL_CATALOG_URL, apiKey: !!env().NATIONAL_CATALOG_API_KEY },
      env: env().NODE_ENV,
    };
  }

  async logs(input: AdminLogListInput) {
    const skip = (input.page - 1) * input.pageSize;
    const q = input.q?.trim();
    if (input.source === "server") {
      const all = MemoryLogger.entries.filter((e) => (!input.level || e.level === input.level) && (!q || e.message.toLowerCase().includes(q.toLowerCase()) || e.context.toLowerCase().includes(q.toLowerCase())));
      return { total: all.length, page: input.page, pageSize: input.pageSize, items: all.slice(skip, skip + input.pageSize) };
    }
    if (input.source === "organizations") {
      const where: Prisma.AuditLogWhereInput = q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { organization: { name: { contains: q, mode: "insensitive" } } }, { ip: { startsWith: q } }] } : {};
      const [total, items] = await Promise.all([
        this.prisma.auditLog.count({ where }),
        this.prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: input.pageSize, select: { id: true, action: true, entityType: true, entityId: true, changes: true, ip: true, createdAt: true, organization: { select: { id: true, name: true } } } }),
      ]);
      return { total, page: input.page, pageSize: input.pageSize, items };
    }
    const where: Prisma.AdminAuditLogWhereInput = q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { reason: { contains: q, mode: "insensitive" } }, { admin: { email: { contains: q, mode: "insensitive" } } }, { targetId: q }] } : {};
    const [total, items] = await Promise.all([
      this.prisma.adminAuditLog.count({ where }),
      this.prisma.adminAuditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip, take: input.pageSize, select: { id: true, action: true, targetType: true, targetId: true, orgRef: true, changes: true, reason: true, ip: true, createdAt: true, admin: { select: { email: true, fullName: true } } } }),
    ]);
    return { total, page: input.page, pageSize: input.pageSize, items };
  }

  getSettings() {
    return this.settings.get();
  }

  async saveSettings(auth: AuthContext, value: SystemSettings) {
    const before = await this.settings.get();
    const changes = diff(before as unknown as Record<string, unknown>, value as unknown as Record<string, unknown>);
    const saved = await this.settings.save(value, auth.userId);
    if (changes) await this.audit.log(auth, "settings.update", { type: "Setting", id: "system" }, { changes });
    return saved;
  }

  async okedList(q?: string, page = 1) {
    const query = q?.trim();
    const where: Prisma.OkedCodeWhereInput = query ? { OR: [{ code: { startsWith: query } }, { name: { contains: query, mode: "insensitive" } }] } : {};
    const [total, items] = await Promise.all([this.prisma.okedCode.count({ where }), this.prisma.okedCode.findMany({ where, orderBy: { code: "asc" }, skip: (page - 1) * 50, take: 50 })]);
    return { total, page, pageSize: 50, items };
  }

  async okedSave(auth: AuthContext, input: { code: string; name: string; isActive: boolean }) {
    const before = await this.prisma.okedCode.findUnique({ where: { code: input.code } });
    const saved = await this.prisma.okedCode.upsert({ where: { code: input.code }, create: input, update: { name: input.name, isActive: input.isActive } });
    await this.audit.log(auth, before ? "oked.update" : "oked.create", { type: "Oked", id: input.code }, { changes: { before, after: saved } });
    return saved;
  }

  async okedDelete(auth: AuthContext, code: string) {
    const row = await this.prisma.okedCode.findUnique({ where: { code } });
    if (!row) throw notFound("Код ОКЭД");
    await this.prisma.okedCode.delete({ where: { code } });
    await this.audit.log(auth, "oked.delete", { type: "Oked", id: code }, { changes: { before: row } });
  }

  /** Тестовое письмо — только на почту самого администратора, чтобы проверка не превращалась в рассылку. */
  async testMail(auth: AuthContext) {
    const admin = await this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { email: true } });
    if (!env().SMTP_URL) throw new AppError("smtp_not_configured", "SMTP_URL не задан — письма пишутся только в лог сервера.");
    try {
      await this.mail.sendTest(admin.email);
    } catch (e) {
      throw new AppError("mail_failed", `Письмо не отправилось: ${e instanceof Error ? e.message.slice(0, 200) : "ошибка SMTP"}`, HttpStatus.BAD_GATEWAY);
    }
    await this.audit.log(auth, "smtp.test", { type: "Setting", id: "smtp" });
    return { sentTo: admin.email };
  }
}

