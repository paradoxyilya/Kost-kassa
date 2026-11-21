import { z } from "zod";
import { phoneSchema } from "./schemas";

// ---------- открытый api ----------

// что можно дать ключу. read - только смотреть, write - создавать
export const API_SCOPES = ["products:read", "stock:read", "sales:read", "customers:read", "customers:write"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const apiKeyCreateSchema = z.object({
  name: z.string().trim().min(2, "Назовите ключ, например «Интернет-магазин»").max(80),
  scopes: z.array(z.enum(API_SCOPES)).min(1, "Выберите хотя бы одно право"),
});
export type ApiKeyCreateInput = z.infer<typeof apiKeyCreateSchema>;

// ---------- вебхуки ----------

export const WEBHOOK_EVENTS = ["sale.completed", "sale.refunded", "order.status_changed", "stock.low", "customer.created"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export const webhookSchema = z.object({
  url: z
    .string()
    .trim()
    .url("Нужна ссылка вида https://example.kz/hook")
    .max(500)
    .refine((u) => u.startsWith("https://"), "Только https:// - данные о продажах нельзя слать открытым текстом"),
  events: z.array(z.enum(WEBHOOK_EVENTS)).min(1, "Выберите хотя бы одно событие"),
  isActive: z.boolean().default(true),
});
export type WebhookInput = z.infer<typeof webhookSchema>;

export const apiListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().uuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  q: z.string().trim().max(100).optional(),
});
export type ApiListInput = z.infer<typeof apiListSchema>;

export const apiCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(200),
  phone: phoneSchema.optional(),
  email: z.string().trim().email().max(200).optional(),
  marketingConsent: z.boolean().default(false),
});

// ---------- смс ----------

export const SMS_PROVIDERS = ["test", "mobizon"] as const;
export const smsSettingsSchema = z.object({
    provider: z.enum(SMS_PROVIDERS),
    apiKey: z.string().trim().max(200).optional(),
    // имя отправителя (альфа-имя), его регистрируют у провайдера
    sender: z.string().trim().max(11).optional(),
  });
// ключ можно не присылать, если он уже сохранён - это проверяет сервер
export type SmsSettingsInput = z.infer<typeof smsSettingsSchema>;

export const campaignSchema = z.object({
  name: z.string().trim().min(2, "Назовите рассылку").max(120),
  text: z.string().trim().min(3, "Напишите текст").max(480, "Слишком длинно, максимум 480 символов (3 смс)"),
  // кому: все с согласием, или только кто давно не покупал / потратил больше суммы / с тегом
  audience: z
    .object({
      lastPurchaseBeforeDays: z.number().int().min(1).max(3650).optional(),
      minSpent: z.number().int().min(0).optional(),
      tag: z.string().trim().max(40).optional(),
    })
    .default({}),
});
export type CampaignInput = z.infer<typeof campaignSchema>;

// 1 смс = 70 символов кириллицей или 160 латиницей; длинные режутся на части по 67/153
export function smsParts(text: string): number {
  if (!text) return 0;
  const unicode = /[^\x00-\x7F]/.test(text);
  const single = unicode ? 70 : 160;
  const part = unicode ? 67 : 153;
  return text.length <= single ? 1 : Math.ceil(text.length / part);
}

// ---------- телефония ----------

// что присылает АТС на наш вебхук. поля называю как у большинства (Binotel, Zadarma, Sipuni)
export const callEventSchema = z.object({
  externalId: z.string().trim().min(1).max(120),
  direction: z.enum(["INBOUND", "OUTBOUND"]),
  from: z.string().trim().min(3).max(30),
  to: z.string().trim().min(3).max(30),
  status: z.enum(["answered", "missed", "busy"]),
  durationSec: z.number().int().min(0).max(86_400).default(0),
  startedAt: z.string().datetime().optional(),
  recordingUrl: z.string().url().max(500).optional(),
});
export type CallEventInput = z.infer<typeof callEventSchema>;

export const callListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  customerId: z.string().uuid().optional(),
});

// ---------- ЭСФ (ИС ЭСФ КГД) ----------

export const ESF_MODES = ["test", "prod"] as const;
export const esfSettingsSchema = z.object({ mode: z.enum(ESF_MODES) });
// шаг 1: тикет на ИИН того, кто подписывает
export const esfTicketSchema = z.object({ iin: z.string().trim().regex(/^\d{12}$/, "ИИН - 12 цифр") });
// шаг 2: тикет, подписанный в NCALayer (XMLDSig)
export const esfSessionSchema = z.object({ signedAuthTicket: z.string().min(50).max(50_000) });
// отправка: подпись тела ЭСФ (сырой base64 из NCALayer) и сертификат подписанта
export const esfSendSchema = z.object({
  signature: z.string().trim().min(20).max(400),
  certificate: z.string().trim().min(100).max(20_000),
  signatureType: z.enum(["COMPANY", "OPERATOR"]).default("COMPANY"),
});
export type EsfSendInput = z.infer<typeof esfSendSchema>;