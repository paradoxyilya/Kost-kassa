import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthContext } from "../../common/auth-context";
import { AppError, notFound } from "../../common/errors";
import { PrismaService } from "../../infra/prisma.service";

const ACTIVE = ["WAITING", "OPEN"] as const;

/**
 * Чат с живым оператором поддержки Kassa. Работает поверх диалога с ИИ-помощником: если ИИ не помог,
 * пользователь нажимает «Позвать оператора» — диалог встаёт в очередь (WAITING), оператор видит всю
 * переписку с ИИ и отвечает (OPEN), затем одна из сторон закрывает обращение (CLOSED).
 * Обмен сообщениями — опросом раз в несколько секунд: без WebSocket, чтобы работать за любым прокси.
 */
@Injectable()
export class SupportService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Сторона пользователя ──

  /** Позвать оператора: в текущем диалоге или в новом. Повторный вызов в активном обращении ничего не ломает. */
  async request(auth: AuthContext, input: { conversationId?: string; message?: string; page?: string }) {
    let conv = input.conversationId ? await this.prisma.assistantConversation.findFirst({ where: { id: input.conversationId, userId: auth.userId, deletedAt: null } }) : null;
    if (input.conversationId && !conv) throw notFound("Диалог");
    const now = new Date();
    if (!conv) {
      conv = await this.prisma.assistantConversation.create({
        data: { userId: auth.userId, orgRef: auth.orgId, title: input.message ? input.message.replace(/\s+/g, " ").slice(0, 60) : "Вопрос оператору", supportStatus: "WAITING", supportRequestedAt: now, userSeenAt: now },
      });
    } else if (!conv.supportStatus || conv.supportStatus === "CLOSED") {
      conv = await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { supportStatus: "WAITING", supportRequestedAt: now, supportClosedAt: null, operatorId: null, operatorSeenAt: null, userSeenAt: now } });
    }
    if (input.message) await this.addMessage(conv.id, "USER", input.message, { page: input.page ?? null });
    return this.userView(auth, conv.id);
  }

  async userMessage(auth: AuthContext, id: string, message: string) {
    const conv = await this.ownConversation(auth, id);
    if (!conv.supportStatus || conv.supportStatus === "CLOSED") throw new AppError("support_closed", "Обращение закрыто. Чтобы снова написать оператору, нажмите «Позвать оператора».", HttpStatus.CONFLICT);
    await this.addMessage(conv.id, "USER", message);
    await this.prisma.assistantConversation.update({ where: { id: conv.id }, data: { userSeenAt: new Date() } });
    return this.userView(auth, conv.id);
  }

  async userClose(auth: AuthContext, id: string) {
    const conv = await this.ownConversation(auth, id);
    if (conv.supportStatus && conv.supportStatus !== "CLOSED") {
      await this.prisma.assistantConversation.update({ where: { id }, data: { supportStatus: "CLOSED", supportClosedAt: new Date() } });
    }
    return this.userView(auth, id);
  }

  /** Активное обращение пользователя и число непрочитанных ответов — для значка на кнопке помощника. */
  async userSummary(userId: string) {
    const conv = await this.prisma.assistantConversation.findFirst({
      where: { userId, deletedAt: null, supportStatus: { in: [...ACTIVE] } },
      orderBy: { updatedAt: "desc" },
      select: { id: true, supportStatus: true, userSeenAt: true },
    });
    if (!conv) return null;
    const unread = await this.prisma.assistantMessage.count({ where: { conversationId: conv.id, role: "OPERATOR", ...(conv.userSeenAt ? { createdAt: { gt: conv.userSeenAt } } : {}) } });
    return { conversationId: conv.id, status: conv.supportStatus, unread };
  }

  /** Переписка глазами пользователя; заодно отмечает её прочитанной. */
  async userView(auth: AuthContext, id: string) {
    const conv = await this.ownConversation(auth, id);
    await this.prisma.assistantConversation.update({ where: { id }, data: { userSeenAt: new Date() } });
    const messages = await this.prisma.assistantMessage.findMany({ where: { conversationId: id }, orderBy: { createdAt: "asc" }, select: { id: true, role: true, content: true, error: true, support: true, createdAt: true } });
    return { id: conv.id, title: conv.title, supportStatus: conv.supportStatus, operatorName: await this.operatorName(conv.operatorId), messages };
  }

  private async ownConversation(auth: AuthContext, id: string) {
    const conv = await this.prisma.assistantConversation.findFirst({ where: { id, userId: auth.userId, deletedAt: null } });
    if (!conv) throw notFound("Диалог");
    return conv;
  }

  // ── Сторона поддержки (суперадмин) ──

  async list(input: { q?: string; status: "active" | "WAITING" | "OPEN" | "CLOSED" | "all"; page: number; pageSize: number }) {
    const q = input.q?.trim();
    const where: Prisma.AssistantConversationWhereInput = {
      supportStatus: input.status === "all" ? { not: null } : input.status === "active" ? { in: [...ACTIVE] } : input.status,
      ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { user: { email: { contains: q, mode: "insensitive" } } }, { user: { fullName: { contains: q, mode: "insensitive" } } }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.assistantConversation.count({ where }),
      this.prisma.assistantConversation.findMany({
        where,
        // Сначала ждущие оператора — дольше всех ждавшие наверху; затем остальные по свежести.
        orderBy: [{ supportStatus: "asc" }, { updatedAt: "desc" }],
        skip: (input.page - 1) * input.pageSize,
        take: input.pageSize,
        select: {
          id: true,
          title: true,
          orgRef: true,
          supportStatus: true,
          supportRequestedAt: true,
          operatorId: true,
          operatorSeenAt: true,
          updatedAt: true,
          user: { select: { id: true, email: true, fullName: true } },
          messages: { where: { role: { not: "ASSISTANT" } }, orderBy: { createdAt: "desc" }, take: 1, select: { role: true, content: true, createdAt: true } },
        },
      }),
    ]);
    const [orgs, unread] = await Promise.all([
      this.prisma.organization.findMany({ where: { id: { in: rows.map((r) => r.orgRef).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
      Promise.all(rows.map((r) => this.prisma.assistantMessage.count({ where: { conversationId: r.id, role: "USER", support: true, ...(r.operatorSeenAt ? { createdAt: { gt: r.operatorSeenAt } } : {}) } }))),
    ]);
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const operators = await this.operatorNames(rows.map((r) => r.operatorId));
    return {
      total,
      page: input.page,
      pageSize: input.pageSize,
      items: rows.map(({ messages, operatorSeenAt: _seen, ...r }, i) => ({
        ...r,
        organization: r.orgRef ? { id: r.orgRef, name: orgName.get(r.orgRef) ?? "—" } : null,
        operatorName: r.operatorId ? (operators.get(r.operatorId) ?? null) : null,
        lastMessage: messages[0] ?? null,
        unread: unread[i]!,
      })),
    };
  }

  /** Счётчики для значка в меню админки. */
  async counts() {
    const [waiting, open] = await Promise.all([
      this.prisma.assistantConversation.count({ where: { supportStatus: "WAITING" } }),
      this.prisma.assistantConversation.findMany({ where: { supportStatus: "OPEN" }, select: { id: true, operatorSeenAt: true } }),
    ]);
    const unread = await Promise.all(open.map((c) => this.prisma.assistantMessage.count({ where: { conversationId: c.id, role: "USER", support: true, ...(c.operatorSeenAt ? { createdAt: { gt: c.operatorSeenAt } } : {}) } })));
    return { waiting, unanswered: unread.filter((n) => n > 0).length };
  }

  /** Вся переписка, включая ответы ИИ до вызова оператора, — чтобы не переспрашивать пользователя. */
  async adminView(id: string) {
    const conv = await this.prisma.assistantConversation.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, email: true, fullName: true, phone: true, locale: true } },
        messages: { orderBy: { createdAt: "asc" }, select: { id: true, role: true, content: true, support: true, authorId: true, page: true, error: true, createdAt: true } },
      },
    });
    if (!conv || !conv.supportStatus) throw notFound("Обращение");
    await this.prisma.assistantConversation.update({ where: { id }, data: { operatorSeenAt: new Date() } });
    const org = conv.orgRef ? await this.prisma.organization.findUnique({ where: { id: conv.orgRef }, select: { id: true, name: true, bin: true } }) : null;
    const operators = await this.operatorNames(conv.messages.map((m) => m.authorId));
    return {
      id: conv.id,
      title: conv.title,
      supportStatus: conv.supportStatus,
      supportRequestedAt: conv.supportRequestedAt,
      supportClosedAt: conv.supportClosedAt,
      createdAt: conv.createdAt,
      user: conv.user,
      organization: org,
      messages: conv.messages.map((m) => ({ ...m, authorName: m.authorId ? (operators.get(m.authorId) ?? null) : null })),
    };
  }

  async reply(auth: AuthContext, id: string, message: string) {
    const conv = await this.prisma.assistantConversation.findUnique({ where: { id }, select: { id: true, supportStatus: true } });
    if (!conv || !conv.supportStatus) throw notFound("Обращение");
    const now = new Date();
    await this.addMessage(id, "OPERATOR", message, { authorId: auth.userId });
    // Ответ в закрытом обращении снова открывает его: пользователь увидит сообщение в окне помощника.
    await this.prisma.assistantConversation.update({ where: { id }, data: { supportStatus: "OPEN", operatorId: auth.userId, operatorSeenAt: now, supportClosedAt: null } });
    return this.adminView(id);
  }

  async adminClose(id: string) {
    const conv = await this.prisma.assistantConversation.findUnique({ where: { id }, select: { supportStatus: true } });
    if (!conv || !conv.supportStatus) throw notFound("Обращение");
    if (conv.supportStatus !== "CLOSED") await this.prisma.assistantConversation.update({ where: { id }, data: { supportStatus: "CLOSED", supportClosedAt: new Date() } });
    return this.adminView(id);
  }

  // ── Общее ──

  private async addMessage(conversationId: string, role: "USER" | "OPERATOR", content: string, extra: { authorId?: string; page?: string | null } = {}) {
    await this.prisma.$transaction([
      this.prisma.assistantMessage.create({ data: { conversationId, role, content, support: true, authorId: extra.authorId ?? null, page: extra.page ?? null } }),
      this.prisma.assistantConversation.update({ where: { id: conversationId }, data: { messageCount: { increment: 1 } } }),
    ]);
  }

  private async operatorName(id: string | null) {
    if (!id) return null;
    return (await this.operatorNames([id])).get(id) ?? null;
  }

  /** Пользователю показываем только имя оператора (без фамилии и почты). */
  private async operatorNames(ids: (string | null)[]) {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map<string, string>();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true } });
    return new Map(users.map((u) => [u.id, u.fullName.trim().split(/\s+/)[0] || "Оператор"]));
  }
}
