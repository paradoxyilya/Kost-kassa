import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";

// модели компаний, т.е. у кого есть organizationId
const TENANT_MODELS = new Set(Prisma.dmmf.datamodel.models.filter((m) => m.fields.some((f) => f.name === "organizationId")).map((m) => m.name));
// Session хранит выбранную компанию, но она юзера, а не компании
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

  // клиент под одну компанию: organizationId сам подставляется в where и в create.
  // в сервисах работаем только через него, чтобы случайно не залезть в чужую компанию
  forOrg(organizationId: string) {
    return this.$extends(tenantExtension(organizationId));
  }
}
