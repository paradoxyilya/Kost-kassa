import { z } from "zod";

// это публичные тестовые ключи гугл капчи v2, всегда пропускают. только для разработки!
export const RECAPTCHA_TEST_SITE_KEY = "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI";
export const RECAPTCHA_TEST_SECRET = "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe";

const schema = z
  .object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // каким прокси верить в X-Forwarded-For. 1 = ровно один хоп (nginx на этой же машине),
  // тогда X-Forwarded-For, подсунутый клиентом, не подделать. loopback тоже годится, но он
  // доверяет всей цепочке слева - в проде ставь "1"
  TRUST_PROXY: z.string().default("1"),
  // документация api. on/off напрямую или пусто = выключена в проде, включена локально
  SWAGGER: z.enum(["on", "off"]).optional(),
  SWAGGER_USER: z.string().optional(),
  SWAGGER_PASSWORD: z.string().optional(),
  RECAPTCHA_SITE_KEY: z.string().default(RECAPTCHA_TEST_SITE_KEY),
  RECAPTCHA_SECRET_KEY: z.string().default(RECAPTCHA_TEST_SECRET),
  // v2 = галочка "я не робот", v3 = невидимая с оценкой 0..1. какая - зависит от ключа в гугле
  RECAPTCHA_VERSION: z.enum(["v2", "v3"]).default("v2"),
  RECAPTCHA_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
  // чтобы ящик-отправитель не забанили за спам: лимит писем в сутки на сервер и в час с IP
  MAIL_DAILY_LIMIT: z.coerce.number().int().min(1).default(400),
  MAIL_PER_IP_HOURLY: z.coerce.number().int().min(1).default(10),
  // и потолок на один адрес получателя - его не обойти подменой X-Forwarded-For
  MAIL_PER_EMAIL_HOURLY: z.coerce.number().int().min(1).default(4),
  // ключ nationalcatalog.kz, можно не ставить, тогда ищем через открытый api nct.gov.kz
  NATIONAL_CATALOG_API_KEY: z.string().optional(),
  NATIONAL_CATALOG_URL: z.string().default("https://nct.gov.kz"),
  // redis под очереди bullmq, пока только показываю в админке жив он или нет
  REDIS_URL: z.string().optional(),
  PORT: z.coerce.number().int().default(4000),
  API_BIND_ADDRESS: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z.string().min(32, "APP_SECRET должен быть не короче 32 символов"),
  WEB_URL: z.string().default("http://localhost:3000"),
  SMTP_URL: z.string().optional(),
  // тестовый ящик, письма видно на /dev/mail. в production не работает
  DEV_MAILBOX: z.enum(["true", "false"]).default("false"),
  MAIL_FROM: z.string().default("Kassa <no-reply@kassa.local>"),
  ACCESS_TTL_SEC: z.coerce.number().int().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().default(30),
  OTP_TTL_MIN: z.coerce.number().int().default(10),
  })
  .refine((e) => e.NODE_ENV !== "production" || (e.RECAPTCHA_SECRET_KEY !== RECAPTCHA_TEST_SECRET && e.RECAPTCHA_SITE_KEY !== RECAPTCHA_TEST_SITE_KEY), {
    path: ["RECAPTCHA_SECRET_KEY"],
    message: "в production нужны настоящие ключи reCAPTCHA (google.com/recaptcha/admin), тестовые пропускают всех",
  })
  .refine((e) => e.NODE_ENV !== "production" || e.DEV_MAILBOX === "false", { path: ["DEV_MAILBOX"], message: "тестовый ящик нельзя включать в production" });

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

// env проверяем при первом обращении, с кривым конфигом сервер просто не стартанёт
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
