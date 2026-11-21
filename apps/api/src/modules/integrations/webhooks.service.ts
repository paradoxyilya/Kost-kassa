import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHmac, randomUUID } from "node:crypto";
import { lookup } from "node:dns";
import { request } from "node:https";
import { isIP } from "node:net";
import type { WebhookEvent } from "@kassa/shared";
import { PrismaService } from "../../infra/prisma.service";
import { CryptoService } from "../../infra/crypto.service";
import { env } from "../../config/env";

// через сколько повторять, если сервер клиента не ответил 2xx. после последней попытки - FAILED
const RETRY_MIN = [1, 5, 30, 120, 360];
const TICK_MS = 5_000;

// адреса внутри сети: туда вебхук слать нельзя, иначе через нас можно постучаться на наш же сервер (SSRF)
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("ff");
  }
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

@Injectable()
export class WebhooksService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger("Webhooks");
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: PrismaService,
    private readonly crypto: CryptoService,
  ) {}

  onModuleInit() {
    if (env().NODE_ENV !== "test") this.timer = setInterval(() => void this.flush(), TICK_MS);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // кладём событие в очередь для всех подписанных адресов. если передать tx - откатится вместе с операцией
  async emit(orgId: string, event: WebhookEvent, data: unknown, tx: Prisma.TransactionClient = this.db) {
    const endpoints = await tx.webhookEndpoint.findMany({ where: { organizationId: orgId, isActive: true, events: { has: event } }, select: { id: true } });
    if (!endpoints.length) return;
    const payload = JSON.parse(JSON.stringify({ event, createdAt: new Date().toISOString(), data }, (_, v) => (typeof v === "bigint" ? Number(v) : v)));
    await tx.webhookDelivery.createMany({ data: endpoints.map((e) => ({ organizationId: orgId, endpointId: e.id, event, payload, nextAttemptAt: new Date() })) });
  }

  // отправить всё что пора. в проде крутится по таймеру, в тестах зовём руками
  async flush(limit = 20) {
    if (this.running) return;
    this.running = true;
    try {
      const due = await this.db.webhookDelivery.findMany({
        where: { status: "PENDING", nextAttemptAt: { lte: new Date() } },
        orderBy: { nextAttemptAt: "asc" },
        take: limit,
        include: { endpoint: { select: { url: true, secret: true, isActive: true } } },
      });
      for (const d of due) await this.deliver(d);
    } catch (e) {
      this.log.error(`очередь вебхуков: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async deliver(d: { id: string; event: string; payload: Prisma.JsonValue; attempts: number; endpoint: { url: string; secret: string; isActive: boolean } }) {
    const attempts = d.attempts + 1;
    if (!d.endpoint.isActive) {
      await this.db.webhookDelivery.update({ where: { id: d.id }, data: { status: "FAILED", attempts } });
      return;
    }
    const body = JSON.stringify({ id: d.id, ...(d.payload as object) });
    const code = await this.post(d.endpoint.url, body, this.crypto.decrypt(d.endpoint.secret), d.event, d.id).catch(() => 0);
    const ok = code >= 200 && code < 300;
    const wait = RETRY_MIN[attempts - 1];
    await this.db.webhookDelivery.update({
      where: { id: d.id },
      data: { attempts, responseCode: code || null, status: ok ? "DELIVERED" : wait === undefined ? "FAILED" : "PENDING", nextAttemptAt: ok || wait === undefined ? null : new Date(Date.now() + wait * 60_000) },
    });
  }

  // POST с подписью. dns проверяем внутри lookup, так что подменить адрес между проверкой и запросом не выйдет
  post(url: string, body: string, secret: string, event: string, deliveryId: string = randomUUID()): Promise<number> {
    const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
    // если в ссылке сразу IP, lookup не вызывается - проверяем тут
    const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && isPrivateAddress(host)) return Promise.reject(new Error("private address"));
    return new Promise((resolve, reject) => {
      const req = request(
        url,
        {
          method: "POST",
          timeout: 10_000,
          headers: { "content-type": "application/json", "user-agent": "Kassa-Webhooks/1.0", "x-kassa-event": event, "x-kassa-delivery": deliveryId, "x-kassa-signature": signature },
          lookup: (host, opts, cb) =>
            lookup(host, { ...opts, all: false }, (err, address, family) => {
              if (err) return cb(err, "", 4);
              if (isPrivateAddress(String(address))) return cb(new Error("private address"), "", 4);
              cb(null, String(address), family);
            }),
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("timeout", () => req.destroy(new Error("timeout")));
      req.on("error", reject);
      req.end(body);
    });
  }
}
