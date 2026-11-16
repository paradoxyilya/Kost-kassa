import { execSync } from "node:child_process";
import "./env";

/** Перед тестами: миграции на тестовую базу и очистка всех таблиц. */
export default async function globalSetup() {
  execSync("pnpm exec prisma migrate deploy", { stdio: "pipe", env: process.env });
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`);
  await prisma.$disconnect();
}
