import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { ASSISTANT_MODELS, ASSISTANT_PROVIDERS } from "@kassa/shared";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";
import { AssistantLlm } from "../assistant/assistant-llm";

const DAY = 86_400_000;

/** ИИ-помощник глазами администратора платформы: использование, расход токенов, история диалогов. */
@Injectable()
export class AdminAssistantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: AssistantLlm,
    private readonly settings: SettingsService,
  ) {}

  /** Модели выбранного провайдера — спрашиваем у самого сервиса, чтобы не гадать с названиями. */
  async models(provider: string, baseUrl?: string) {
    const p = ASSISTANT_PROVIDERS.find((x) => x.value === provider);
    if (!p) throw new AppError("validation", "Неизвестный провайдер");
    if (p.value === "anthropic") return { models: ASSISTANT_MODELS.map((m) => m.value), configured: this.llm.isConfigured({ provider: p.value, baseUrl: "" }) };
    const s = { provider: p.value, baseUrl: p.value === "custom" ? (baseUrl ?? "") : "" };
    if (p.value === "custom" && !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1))/.test(s.baseUrl)) throw new AppError("validation", "Адрес https://… или http://localhost…");
    if (!this.llm.isConfigured(s)) return { models: [], configured: false, error: `Не задан ключ ${p.keyEnv} в apps/api/.env` };
    try {
      return { models: await this.llm.listModels(s), configured: true };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { models: [], configured: true, error: p.value === "ollama" && /fetch failed|ECONNREFUSED/i.test(message) ? "Ollama не запущена на этом компьютере (http://localhost:11434)" : `Сервис ответил ошибкой: ${message.slice(0, 200)}` };
    }
  }

  async stats() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(today.getTime() - 6 * DAY);
    const [questionsToday, questionsWeek, usersToday, tokensToday, errorsToday, refusalsWeek, conversations, activeSessions] = await Promise.all([
      this.prisma.assistantMessage.count({ where: { role: "USER", support: false, createdAt: { gte: today } } }),
      this.prisma.assistantMessage.count({ where: { role: "USER", support: false, createdAt: { gte: weekAgo } } }),
      this.prisma.assistantConversation.findMany({ where: { messages: { some: { role: "USER", createdAt: { gte: today } } } }, distinct: ["userId"], select: { userId: true } }),
      this.prisma.assistantMessage.aggregate({ where: { role: "ASSISTANT", createdAt: { gte: today } }, _sum: { inputTokens: true, outputTokens: true, cacheReadTokens: true, cacheWriteTokens: true } }),
      this.prisma.assistantMessage.count({ where: { error: { not: null }, createdAt: { gte: today } } }),
      this.prisma.assistantMessage.count({ where: { stopReason: "refusal", createdAt: { gte: weekAgo } } }),
      this.prisma.assistantConversation.count(),
      // «Активная сессия» — диалог, в котором писали за последние 30 минут.
      this.prisma.assistantConversation.count({ where: { updatedAt: { gte: new Date(now.getTime() - 30 * 60_000) } } }),
    ]);
    const t = tokensToday._sum;
    const input = (t.inputTokens ?? 0) + (t.cacheReadTokens ?? 0) + (t.cacheWriteTokens ?? 0);
    const s = (await this.settings.get()).assistant;
    return {
      configured: this.llm.isConfigured(s),
      provider: s.provider,
      model: s.model,
      keyEnv: ASSISTANT_PROVIDERS.find((p) => p.value === s.provider)?.keyEnv ?? null,
      questionsToday,
      questionsWeek,
      usersToday: usersToday.length,
      activeSessions,
      conversations,
      errorsToday,
      refusalsWeek,
      tokensToday: { input: t.inputTokens ?? 0, output: t.outputTokens ?? 0, cacheRead: t.cacheReadTokens ?? 0, cacheWrite: t.cacheWriteTokens ?? 0, cacheHitRatio: input ? (t.cacheReadTokens ?? 0) / input : 0 },
    };
  }

  async conversations(input: { q?: string; page: number; pageSize: number }) {
    const q = input.q?.trim();
    const where: Prisma.AssistantConversationWhereInput = q
      ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { user: { email: { contains: q, mode: "insensitive" } } }, { messages: { some: { content: { contains: q, mode: "insensitive" } } } }] }
      : {};
    const [total, rows] = await Promise.all([
      this.prisma.assistantConversation.count({ where }),
      this.prisma.assistantConversation.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select: { id: true, title: true, messageCount: true, orgRef: true, createdAt: true, updatedAt: true, deletedAt: true, user: { select: { id: true, email: true, fullName: true } }, _count: { select: { messages: { where: { error: { not: null } } } } } },
      }),
    ]);
    const orgs = await this.prisma.organization.findMany({ where: { id: { in: rows.map((r) => r.orgRef).filter((x): x is string => !!x) } }, select: { id: true, name: true } });
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    return {
      total,
      page: input.page,
      pageSize: input.pageSize,
      items: rows.map(({ _count, ...r }) => ({ ...r, errors: _count.messages, organization: r.orgRef ? { id: r.orgRef, name: orgName.get(r.orgRef) ?? "—" } : null })),
    };
  }

  async conversation(id: string) {
    const conv = await this.prisma.assistantConversation.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, fullName: true } },
        messages: { orderBy: { createdAt: "asc" }, select: { id: true, role: true, content: true, page: true, model: true, stopReason: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, error: true, createdAt: true } },
      },
    });
    if (!conv) throw notFound("Диалог");
    return conv;
  }
}
