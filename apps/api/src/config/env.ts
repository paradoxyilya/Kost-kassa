import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z.string().min(32, "APP_SECRET должен быть не короче 32 символов"),
  WEB_URL: z.string().default("http://localhost:3000"),
  SMTP_URL: z.string().optional(),
  // Тестовый почтовый ящик: письма видны на странице /dev/mail. Только для демонстраций, в production игнорируется.
  DEV_MAILBOX: z.enum(["true", "false"]).default("false"),
  MAIL_FROM: z.string().default("Kassa <no-reply@kassa.local>"),
  ACCESS_TTL_SEC: z.coerce.number().int().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().default(30),
  OTP_TTL_MIN: z.coerce.number().int().default(10),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Переменные окружения, проверенные при первом обращении. Сервер не стартует с неверной конфигурацией. */
export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
      throw new Error(`Неверная конфигурация окружения:\n${lines}`);
    }
    cached = parsed.data;
  }
  return cached;
}
