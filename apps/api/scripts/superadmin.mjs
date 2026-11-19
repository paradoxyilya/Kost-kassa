// Выдать или снять роль администратора платформы (SUPERADMIN).
// Первого администратора назначают только этой командой — из веба роль может выдать лишь другой администратор.
//
//   pnpm --filter @kassa/api superadmin you@company.kz            — выдать
//   pnpm --filter @kassa/api superadmin you@company.kz --revoke   — снять
//   pnpm --filter @kassa/api superadmin --list                    — показать всех
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const args = process.argv.slice(2);

try {
  if (args.includes("--list")) {
    const admins = await prisma.user.findMany({ where: { platformRole: "SUPERADMIN" }, select: { email: true, fullName: true, totpEnabledAt: true } });
    if (!admins.length) console.log("Администраторов платформы нет.");
    for (const a of admins) console.log(`${a.email}\t${a.fullName || "—"}\t2FA: ${a.totpEnabledAt ? "включена" : "ВЫКЛЮЧЕНА"}`);
  } else {
    const email = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
    if (!email) {
      console.error("Укажите почту: pnpm --filter @kassa/api superadmin you@company.kz [--revoke]");
      process.exit(1);
    }
    const revoke = args.includes("--revoke");
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      console.error(`Пользователь ${email} не найден. Сначала зарегистрируйтесь или войдите по коду на сайте.`);
      process.exit(1);
    }
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { platformRole: revoke ? null : "SUPERADMIN" } }),
      prisma.adminAuditLog.create({ data: { adminId: user.id, action: revoke ? "user.superadmin.revoke" : "user.superadmin.grant", targetType: "User", targetId: user.id, reason: "Командная строка (scripts/superadmin.mjs)", changes: { email } } }),
    ]);
    console.log(revoke ? `Роль администратора платформы снята: ${email}` : `${email} — администратор платформы. Войдите заново и откройте /admin.`);
    if (!revoke && !user.totpEnabledAt) console.log("Совет: включите двухфакторную защиту в Настройки → Безопасность.");
  }
} finally {
  await prisma.$disconnect();
}
