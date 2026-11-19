import { z } from "zod";

// Публичные тестовые ключи Google reCAPTCHA v2: виджет работает и всегда пропускает. Только для разработки.
export const RECAPTCHA_TEST_SITE_KEY = "6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI";
export const RECAPTCHA_TEST_SECRET = "6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe";

const schema = z
  .object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Каким прокси верить в X-Forwarded-For. loopback — только Next.js на этой же машине; подделать IP снаружи нельзя.
  TRUST_PROXY: z.string().default("loopback"),
  RECAPTCHA_SITE_KEY: z.string().default(RECAPTCHA_TEST_SITE_KEY),
  RECAPTCHA_SECRET_KEY: z.string().default(RECAPTCHA_TEST_SECRET),
  // v2 — галочка «Я не робот»; v3 — невидимая проверка с оценкой 0…1. Тип задаётся при создании ключа в Google.
  RECAPTCHA_VERSION: z.enum(["v2", "v3"]).default("v2"),
  RECAPTCHA_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
  // Защита почтового ящика-отправителя от спама: писем в сутки на весь сервер и в час с одного IP.
  MAIL_DAILY_LIMIT: z.coerce.number().int().min(1).default(400),
  MAIL_PER_IP_HOURLY: z.coerce.number().int().min(1).default(10),
  // Ключ портала nationalcatalog.kz (необязательно): без него поиск идёт через открытый API nct.gov.kz.
  NATIONAL_CATALOG_API_KEY: z.string().optional(),
  NATIONAL_CATALOG_URL: z.string().default("https://nct.gov.kz"),
  // Redis для очередей BullMQ (этапы 4 и 6). Пока используется только для проверки состояния в админ-панели.
  REDIS_URL: z.string().optional(),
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
  })
  .refine((e) => e.NODE_ENV !== "production" || (e.RECAPTCHA_SECRET_KEY !== RECAPTCHA_TEST_SECRET && e.RECAPTCHA_SITE_KEY !== RECAPTCHA_TEST_SITE_KEY), {
    path: ["RECAPTCHA_SECRET_KEY"],
    message: "в production нужны настоящие ключи reCAPTCHA (google.com/recaptcha/admin), тестовые пропускают всех",
  })
  .refine((e) => e.NODE_ENV !== "production" || e.DEV_MAILBOX === "false", { path: ["DEV_MAILBOX"], message: "тестовый ящик нельзя включать в production" });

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
