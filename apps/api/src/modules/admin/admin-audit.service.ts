import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthContext } from "../../common/auth-context";
import { PrismaService } from "../../infra/prisma.service";

type Db = PrismaService | Prisma.TransactionClient;

/** Журнал действий администраторов платформы: кто, что, над чем, почему, откуда. Только добавление. */
@Injectable()
export class AdminAuditService {
  constructor(private readonly prisma: PrismaService) {}

  log(
    auth: AuthContext,
    action: string,
    target: { type: "Organization" | "User" | "Membership" | "Subscription" | "Setting" | "Oked"; id?: string; orgRef?: string },
    opts: { changes?: unknown; reason?: string } = {},
    tx?: Db,
  ) {
    return (tx ?? this.prisma).adminAuditLog.create({
      data: {
        adminId: auth.userId,
        action,
        targetType: target.type,
        targetId: target.id ?? null,
        orgRef: target.orgRef ?? null,
        changes: (opts.changes ?? undefined) as Prisma.InputJsonValue | undefined,
        reason: opts.reason ?? null,
        ip: auth.ip ?? null,
        userAgent: auth.userAgent ?? null,
      },
    });
  }
}
