import { Injectable, Logger } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";

/**
 * Тестовый ОФД (mock). Настоящий ОФД (Транстелеком, Казахтелеком…) подключается адаптером с тем же контрактом.
 * Задержку и долю отказов задаёт суперадмин (Настройки → Тестовый ОФД) — чтобы проверить автономный режим кассы.
 * Если ОФД «не ответил», чек всё равно пробит: он помечается OFFLINE и досылается позже (при следующем чеке или закрытии смены).
 */
@Injectable()
export class OfdService {
  private readonly logger = new Logger("OFD");

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Отправляет фискальный документ. Возвращает итоговый статус. */
  async send(receiptId: string): Promise<{ status: "SENT" | "OFFLINE"; fiscalSign: string | null; receiptNumber: string | null }> {
    const { ofdMock } = await this.settings.get();
    if (ofdMock.latencyMs > 0) await new Promise((r) => setTimeout(r, Math.min(ofdMock.latencyMs, 15_000)));
    const failed = ofdMock.failRatePct > 0 && randomInt(100) < ofdMock.failRatePct;
    if (failed) {
      const r = await this.prisma.fiscalReceipt.update({
        where: { id: receiptId },
        data: { status: "OFFLINE", isOffline: true, attempts: { increment: 1 }, error: "ОФД не ответил — документ сохранён в автономном режиме" },
        select: { saleId: true },
      });
      if (r.saleId) await this.prisma.sale.update({ where: { id: r.saleId }, data: { isOffline: true } });
      return { status: "OFFLINE", fiscalSign: null, receiptNumber: null };
    }
    const fiscalSign = String(randomInt(1_000_000_000, 9_999_999_999));
    const receiptNumber = String(randomInt(100_000_000, 999_999_999));
    await this.prisma.fiscalReceipt.update({
      where: { id: receiptId },
      data: { status: "SENT", fiscalSign, receiptNumber, qrUrl: `mock-ofd://check?fp=${fiscalSign}`, attempts: { increment: 1 }, error: null, sentAt: new Date(), responsePayload: { provider: "MOCK", fiscalSign, receiptNumber } },
    });
    return { status: "SENT", fiscalSign, receiptNumber };
  }

  /** Досылает документы, пробитые без связи с ОФД. */
  async resendOffline(registerId: string) {
    const pending = await this.prisma.fiscalReceipt.findMany({ where: { registerId, status: { in: ["OFFLINE", "PENDING"] } }, select: { id: true }, take: 100, orderBy: { createdAt: "asc" } });
    let sent = 0;
    for (const p of pending) {
      try {
        if ((await this.send(p.id)).status === "SENT") sent++;
      } catch (e) {
        this.logger.warn(`Не удалось дослать документ ${p.id}: ${e instanceof Error ? e.message : e}`);
      }
    }
    return { pending: pending.length, sent };
  }
}
