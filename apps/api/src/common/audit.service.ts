import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../infra/prisma.service";
import type { AuthContext } from "./auth-context";

type Db = Pick<PrismaService, "auditLog"> | Prisma.TransactionClient;

/** Сравнивает объекты и оставляет только изменившиеся поля. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>): { before: Partial<T>; after: Partial<T> } | null {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (after[key] !== undefined && JSON.stringify(before[key], bigint) !== JSON.stringify(after[key], bigint)) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return Object.keys(a).length ? { before: b, after: a } : null;
}

const bigint = (_: string, v: unknown) => (typeof v === "bigint" ? Number(v) : v);

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Запись в журнал действий. Передайте tx, чтобы запись попала в ту же транзакцию, что и изменение. */
  async log(auth: Pick<AuthContext, "membershipId" | "ip" | "userAgent"> & { orgId: string }, action: string, entity: { type: string; id?: string }, changes?: unknown, tx?: Db) {
    await (tx ?? this.prisma).auditLog.create({
      data: {
        organizationId: auth.orgId,
        actorId: auth.membershipId,
        action,
        entityType: entity.type,
        entityId: entity.id,
        changes: changes == null ? Prisma.JsonNull : (JSON.parse(JSON.stringify(changes, bigint)) as Prisma.InputJsonValue),
        ip: auth.ip,
        userAgent: auth.userAgent,
      },
    });
  }
}
