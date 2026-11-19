import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { PERMISSION_GROUPS } from "@kassa/shared";
import type { Response } from "express";
import type { AuthContext } from "../../common/auth-context";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";
import { SettingsService } from "../../infra/settings.service";
import { AssistantLlm, type LlmStream } from "./assistant-llm";
import { KASSA_KNOWLEDGE } from "./knowledge";
import { SupportService } from "./support.service";

const HISTORY_LIMIT = 40; // последних сообщений диалога, которые уходят модели
const PAGE_NAMES: Record<string, string> = {
  "/dashboard": "Обзор",
  "/stock": "Товары и склад",
  "/pos": "Касса",
  "/settings": "Настройки",
  "/start": "С чего начнём",
  "/welcome": "Создание компании",
};

function startOfDay() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Понятное человеку сообщение вместо ошибки SDK. Порядок — от частного к общему. */
function explain(e: unknown): { message: string; log: boolean } {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { message: "Помощник не настроен: администратору нужно проверить ключ API нейросети.", log: true };
  if (e instanceof Anthropic.RateLimitError) return { message: "Помощнику сейчас пишут слишком многие (или исчерпан бесплатный лимит). Попробуйте через минуту.", log: true };
  if (e instanceof Anthropic.NotFoundError) return { message: "Выбранная модель недоступна. Администратору нужно выбрать другую модель.", log: true };
  if (e instanceof Anthropic.OverloadedError || e instanceof Anthropic.InternalServerError) return { message: "Сервис ИИ временно перегружен. Попробуйте ещё раз через минуту.", log: true };
  if (e instanceof Anthropic.APIConnectionTimeoutError) return { message: "Сервис ИИ не ответил вовремя. Попробуйте ещё раз.", log: true };
  if (e instanceof Anthropic.APIConnectionError) return { message: "Нет связи с сервисом ИИ. Проверьте интернет на сервере.", log: true };
  if (e instanceof Anthropic.BadRequestError) return { message: "Не получилось обработать вопрос. Попробуйте переформулировать или начните новый диалог.", log: true };
  if (e instanceof Anthropic.APIError) return { message: "Сервис ИИ вернул ошибку. Попробуйте ещё раз.", log: true };
  return { message: "Что-то пошло не так. Попробуйте ещё раз.", log: true };
}

@Injectable()
export class AssistantService {
  private readonly logger = new Logger("Assistant");

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly llm: AssistantLlm,
    private readonly support: SupportService,
  ) {}

  /** Вопросы к ИИ за сегодня. Переписка с оператором лимит не тратит. */
  private async usedToday(userId: string) {
    return this.prisma.assistantMessage.count({ where: { role: "USER", support: false, createdAt: { gte: startOfDay() }, conversation: { userId } } });
  }

  async status(auth: AuthContext) {
    const s = (await this.settings.get()).assistant;
    const [used, support] = await Promise.all([this.usedToday(auth.userId), this.support.userSummary(auth.userId)]);
    const configured = this.llm.isConfigured(s);
    return { enabled: s.enabled && configured, configured, remainingToday: Math.max(0, s.dailyLimitPerUser - used), dailyLimit: s.dailyLimitPerUser, support };
  }

  conversations(auth: AuthContext) {
    return this.prisma.assistantConversation.findMany({
      where: { userId: auth.userId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 30,
      select: { id: true, title: true, messageCount: true, updatedAt: true },
    });
  }

  /** Переписка: ответы ИИ и, если звали оператора, его сообщения. Открытие отмечает её прочитанной. */
  messages(auth: AuthContext, id: string) {
    return this.support.userView(auth, id);
  }

  /** «Очистить историю»: диалог скрывается от пользователя (поддержка видит его в журнале). */
  async remove(auth: AuthContext, id?: string) {
    await this.prisma.assistantConversation.updateMany({ where: { userId: auth.userId, deletedAt: null, ...(id ? { id } : {}) }, data: { deletedAt: new Date() } });
  }

  /** Контекст пользователя — меняется между запросами, поэтому идёт после закэшированной базы знаний. */
  private async context(auth: AuthContext, page?: string) {
    const [user, membership] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: auth.userId }, select: { fullName: true, locale: true } }),
      auth.membershipId ? this.prisma.membership.findUnique({ where: { id: auth.membershipId }, select: { isOwner: true, role: { select: { name: true } }, organization: { select: { name: true } } } }) : null,
    ]);
    const allowed = PERMISSION_GROUPS.flatMap((g) => g.permissions.filter((p) => auth.isOwner || auth.permissions.has(p.code)).map((p) => p.title));
    const pageName = page ? (Object.entries(PAGE_NAMES).find(([k]) => page === k || page.startsWith(k + "/"))?.[1] ?? page) : null;
    return [
      "<user_context>",
      `Имя: ${user.fullName || "не указано"}. Язык интерфейса: ${user.locale}.`,
      membership ? `Компания: «${membership.organization.name}». Роль: ${membership.isOwner ? "Владелец (все права)" : membership.role.name}.` : "Компании у пользователя пока нет.",
      membership && !membership.isOwner ? `Разрешено: ${allowed.join("; ") || "ничего"}. Если нужного права нет — посоветуй обратиться к владельцу.` : "",
      pageName ? `Сейчас открыт раздел: «${pageName}».` : "",
      `Сегодня: ${new Date().toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })}.`,
      "</user_context>",
    ]
      .filter(Boolean)
      .join("\n");
  }

  /**
   * Вопрос → потоковый ответ (Server-Sent Events). События: meta (id диалога), delta (кусок текста),
   * done (итог), error (понятное сообщение). Вопрос и ответ сохраняются в истории.
   */
  async chat(auth: AuthContext, input: { conversationId?: string; message: string; page?: string }, res: Response, onClose: (cb: () => void) => void) {
    const s = (await this.settings.get()).assistant;
    if (input.conversationId) {
      const active = await this.prisma.assistantConversation.findFirst({ where: { id: input.conversationId, userId: auth.userId, supportStatus: { in: ["WAITING", "OPEN"] } }, select: { id: true } });
      if (active) throw new AppError("support_active", "В этом диалоге отвечает оператор поддержки — напишите ему.", HttpStatus.CONFLICT);
    }
    if (!s.enabled) throw new AppError("assistant_disabled", "Помощник временно выключен администратором.", HttpStatus.SERVICE_UNAVAILABLE);
    if (!this.llm.isConfigured(s)) throw new AppError("assistant_not_configured", "Помощник не настроен: администратору нужно указать ключ API нейросети.", HttpStatus.SERVICE_UNAVAILABLE);
    if ((await this.usedToday(auth.userId)) >= s.dailyLimitPerUser) {
      throw new AppError("assistant_daily_limit", `На сегодня лимит вопросов исчерпан (${s.dailyLimitPerUser}). Завтра счётчик обнулится.`, HttpStatus.TOO_MANY_REQUESTS);
    }

    let conv = input.conversationId ? await this.prisma.assistantConversation.findFirst({ where: { id: input.conversationId, userId: auth.userId, deletedAt: null } }) : null;
    if (input.conversationId && !conv) throw notFound("Диалог");
    conv ??= await this.prisma.assistantConversation.create({ data: { userId: auth.userId, orgRef: auth.orgId, title: input.message.replace(/\s+/g, " ").slice(0, 60) } });

    const history = await this.prisma.assistantMessage.findMany({
      where: { conversationId: conv.id, error: null, support: false }, // переписка с оператором — не для ИИ
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
      select: { role: true, content: true },
    });
    await this.prisma.assistantMessage.create({ data: { conversationId: conv.id, role: "USER", content: input.message, page: input.page ?? null } });

    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [...history.reverse().map((m) => ({ role: m.role === "USER" ? ("user" as const) : ("assistant" as const), content: m.content })), { role: "user", content: input.message }];
    // История начинается с вопроса пользователя — после обрезки по HISTORY_LIMIT первым мог оказаться ответ.
    while (messages[0]?.role === "assistant") messages.shift();

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send("meta", { conversationId: conv.id, title: conv.title });

    // Неизменная часть (база знаний + инструкции администратора) — первым блоком и в кэше; контекст пользователя — после.
    const stable = s.instructions ? `${KASSA_KNOWLEDGE}\n\n<operator_instructions>\n${s.instructions}\n</operator_instructions>` : KASSA_KNOWLEDGE;
    const claude = s.provider === "anthropic";
    const params = {
      model: s.model,
      max_tokens: s.maxTokens,
      system: [
        { type: "text" as const, text: stable, cache_control: { type: "ephemeral" as const } },
        { type: "text" as const, text: await this.context(auth, input.page) },
      ],
      messages,
      // Только для Claude: глубина рассуждений и резервная модель при отказе (Haiku резерв не поддерживает).
      ...(claude ? { output_config: { effort: s.effort } } : {}),
      ...(claude && s.model !== "claude-haiku-5-5" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    };

    let text = "";
    let stream: LlmStream | null = null;
    let aborted = false;
    onClose(() => {
      aborted = true;
      stream?.abort();
    });

    try {
      stream = this.llm.stream(s, params);
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          text += event.delta.text;
          send("delta", { text: event.delta.text });
        }
      }
      const final = await stream.finalMessage();
      let note = "";
      if (final.stop_reason === "refusal") note = text ? "\n\n_Ответ прерван: с этим вопросом помочь не могу._" : "С этим вопросом помочь не могу. Спросите, пожалуйста, о работе в Kassa.";
      else if (final.stop_reason === "max_tokens") note = "\n\n_Ответ получился слишком длинным и обрезан — уточните, какая часть интересует._";
      if (note) {
        text += note;
        send("delta", { text: note });
      }
      const saved = await this.prisma.assistantMessage.create({
        data: {
          conversationId: conv.id,
          role: "ASSISTANT",
          content: text,
          model: final.model,
          stopReason: final.stop_reason,
          inputTokens: final.usage.input_tokens,
          outputTokens: final.usage.output_tokens,
          cacheReadTokens: final.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: final.usage.cache_creation_input_tokens ?? 0,
        },
      });
      await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { messageCount: { increment: 2 } } });
      send("done", { messageId: saved.id, stopReason: final.stop_reason });
    } catch (e) {
      if (aborted || e instanceof Anthropic.APIUserAbortError) {
        // Пользователь закрыл чат или нажал «Стоп» — сохраняем то, что успело прийти.
        if (text) await this.prisma.assistantMessage.create({ data: { conversationId: conv.id, role: "ASSISTANT", content: text + " …", stopReason: "aborted" } });
        await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { messageCount: { increment: text ? 2 : 1 } } });
      } else {
        const { message, log } = explain(e);
        if (log) this.logger.warn(`Ошибка ассистента (${s.provider}/${s.model}): ${e instanceof Error ? e.message : String(e)}`);
        await this.prisma.assistantMessage.create({ data: { conversationId: conv.id, role: "ASSISTANT", content: text, error: message, model: s.model } });
        await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { messageCount: { increment: 2 } } });
        send("error", { message });
      }
    } finally {
      res.end();
    }
  }
}
