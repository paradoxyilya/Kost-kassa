import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

/** Модели арендатора — все, у которых есть поле organizationId. */
const TENANT_MODELS = new Set(Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === "organizationId")).map((m) => m.name));
// Session хранит выбранную организацию, но принадлежит пользователю, а не организации.
TENANT_MODELS.delete("Session");

const WHERE_OPS = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy", "update", "updateMany", "updateManyAndReturn", "delete", "deleteMany"]);

function tenantExtension(organizationId: string) {
  return Prisma.defineExtension({
    name: "tenant",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.has(model)) return query(args);
          const a = args as Record<string, any>;
          if (WHERE_OPS.has(operation)) {
            a.where = { ...a.where, organizationId };
          } else if (operation === "create") {
            a.data = { ...a.data, organizationId };
          } else if (operation === "createMany" || operation === "createManyAndReturn") {
            a.data = (Array.isArray(a.data) ? a.data : [a.data]).map((d: object) => ({ ...d, organizationId }));
          } else if (operation === "upsert") {
            a.where = { ...a.where, organizationId };
            a.create = { ...a.create, organizationId };
          }
          return query(a);
        },
      },
    },
  });
}

export type TenantClient = ReturnType<PrismaService["forOrg"]>;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /**
   * Клиент, ограниченный одной организацией: organizationId автоматически
   * добавляется в условия чтения и изменения и в создаваемые записи.
   * Доменные сервисы работают только через него.
   */
  forOrg(organizationId: string) {
    return this.$extends(tenantExtension(organizationId));
  }
}
