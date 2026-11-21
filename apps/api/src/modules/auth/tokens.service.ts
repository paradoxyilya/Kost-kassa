import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { env } from "../../config/env";
import type { AccessPayload } from "../../common/auth.guard";
import { AppError, unauthorized } from "../../common/errors";
import { CryptoService } from "../../infra/crypto.service";
import { PrismaService } from "../../infra/prisma.service";

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

// сколько можно повторить уже заменённый refresh (оборванный запрос при быстром F5)
const REUSE_GRACE_MS = 60_000;

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// access - короткий jwt. refresh - рандомная строка, в базе только хэш.
// при каждом обновлении refresh новый. если пришёл уже использованный - значит украли, рубим всю цепочку
@Injectable()
export class TokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
  ) {}

  private async access(userId: string, sessionId: string, organizationId: string | null): Promise<string> {
    const payload: AccessPayload = { typ: "access", sub: userId, sid: sessionId };
    if (organizationId) {
      const membership = await this.prisma.membership.findFirst({ where: { userId, organizationId, status: "ACTIVE", deletedAt: null }, select: { id: true } });
      if (membership) {
        payload.org = organizationId;
        payload.mid = membership.id;
      }
    }
    return this.jwt.signAsync(payload, { expiresIn: env().ACCESS_TTL_SEC });
  }

  private async createSession(userId: string, organizationId: string | null, meta: RequestMeta, familyId: string = randomUUID()): Promise<TokenPair> {
    const refreshToken = this.crypto.randomToken(48);
    const session = await this.prisma.session.create({
      data: {
        userId,
        organizationId,
        familyId,
        refreshTokenHash: this.crypto.hmac(refreshToken),
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 300),
        expiresAt: new Date(Date.now() + env().REFRESH_TTL_DAYS * 86_400_000),
      },
    });
    return { accessToken: await this.access(userId, session.id, organizationId), refreshToken, expiresIn: env().ACCESS_TTL_SEC };
  }

  issue(userId: string, organizationId: string | null, meta: RequestMeta): Promise<TokenPair> {
    return this.createSession(userId, organizationId, meta);
  }

  async rotate(refreshToken: string, meta: RequestMeta): Promise<TokenPair & { userId: string }> {
    const session = await this.prisma.session.findUnique({ where: { refreshTokenHash: this.crypto.hmac(refreshToken) } });
    if (!session) throw unauthorized();
    if (session.expiresAt < new Date()) throw unauthorized();
    const now = new Date();
    // гасим атомарно: из двух одновременных запросов с одним токеном пройдёт один, второй пойдёт по проверке ниже
    const { count } = session.revokedAt ? { count: 0 } : await this.prisma.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: now, rotatedAt: now } });
    if (!count) {
      // токен уже заменён. если это было только что и цепочка жива - это не кража, а оборванный запрос:
      // человек жмёт F5 быстрее, чем браузер успевает сохранить новую cookie. выдаём новый токен вместо выхода
      const fresh = await this.prisma.session.findUnique({ where: { id: session.id }, select: { rotatedAt: true } });
      const inGrace = !!fresh?.rotatedAt && now.getTime() - fresh.rotatedAt.getTime() < REUSE_GRACE_MS;
      const alive = inGrace ? await this.prisma.session.findMany({ where: { familyId: session.familyId, revokedAt: null }, select: { id: true } }) : [];
      if (!alive.length) {
        // токен старый или после выхода из аккаунта - похоже на кражу, рубим всю цепочку
        await this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: now } });
        throw new AppError("token_reused", "Мы заметили повторное использование сессии и завершили её на всех устройствах. Войдите заново.", 401);
      }
      // новый токен, который браузер так и не получил, заменяем ещё одним
      await this.prisma.session.updateMany({ where: { id: { in: alive.map((s) => s.id) }, revokedAt: null }, data: { revokedAt: now, rotatedAt: now } });
    }
    const pair = await this.createSession(session.userId, session.organizationId, meta, session.familyId);
    return { ...pair, userId: session.userId };
  }

  // сменить компанию в сессии + новый access
  async switchOrganization(sessionId: string, userId: string, organizationId: string): Promise<string> {
    await this.prisma.session.update({ where: { id: sessionId }, data: { organizationId } });
    return this.access(userId, sessionId, organizationId);
  }

  async revoke(sessionId: string): Promise<void> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { familyId: true } });
    if (session) await this.prisma.session.updateMany({ where: { familyId: session.familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  // закрыть все сессии кроме текущей, возвращает сколько закрыли
  async revokeOthers(userId: string, sessionId: string): Promise<number> {
    const current = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { familyId: true } });
    const { count } = await this.prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(current ? { familyId: { not: current.familyId } } : {}) },
      data: { revokedAt: new Date() },
    });
    return count;
  }

  async revokeAll(userId: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  twoFactorChallenge(userId: string): Promise<string> {
    return this.jwt.signAsync({ typ: "tfa", sub: userId }, { expiresIn: 300 });
  }

  async verifyTwoFactorChallenge(token: string): Promise<string> {
    try {
      const payload = await this.jwt.verifyAsync<{ typ: string; sub: string }>(token);
      if (payload.typ !== "tfa") throw new Error();
      return payload.sub;
    } catch {
      throw new AppError("challenge_expired", "Время на ввод кода вышло. Начните вход заново.", 401);
    }
  }
}
