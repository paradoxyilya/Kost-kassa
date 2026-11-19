import { z } from "zod";

/** Схемы админ-панели платформы (суперадмин). Те же схемы проверяют формы и сервер. */

export const PLATFORM_ROLES = ["SUPERADMIN"] as const;
export type PlatformRoleCode = (typeof PLATFORM_ROLES)[number];

export const ORG_STATUSES = [
  { value: "ACTIVE", label: "Активна" },
  { value: "PENDING", label: "На модерации" },
  { value: "BLOCKED", label: "Заблокирована" },
] as const;
export type OrgStatus = (typeof ORG_STATUSES)[number]["value"];

const page = z.coerce.number().int().min(1).max(10_000).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const q = z.string().trim().max(100).optional();
const reason = z.string({ error: "Укажите причину" }).trim().min(3, "Укажите причину — она попадёт в журнал и в сообщение компании").max(500, "До 500 символов");

export const adminOrgListSchema = z.object({
  q,
  status: z.enum(["ACTIVE", "PENDING", "BLOCKED"]).optional(),
  plan: z.enum(["FREE", "STANDARD", "UNLIMITED"]).optional(),
  page,
  pageSize,
});

export const adminOrgStatusSchema = z.object({ status: z.enum(["ACTIVE", "PENDING", "BLOCKED"]), reason: reason.optional() }).refine((v) => v.status !== "BLOCKED" || !!v.reason, { path: ["reason"], message: "Укажите причину блокировки" });

export const adminOrgPlanSchema = z.object({
  plan: z.enum(["FREE", "STANDARD", "UNLIMITED"]),
  /** Оплаченный период в месяцах. Для FREE не нужен. */
  months: z.number().int().min(1).max(36).optional(),
  /** Вместо оплаченного периода — продлить пробный период на N дней. */
  trialDays: z.number().int().min(1).max(365).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const adminUserListSchema = z.object({
  q,
  filter: z.enum(["all", "blocked", "superadmin", "no_org"]).default("all"),
  page,
  pageSize,
});

export const adminUserBlockSchema = z.object({ blocked: z.boolean(), reason: reason.optional() }).refine((v) => !v.blocked || !!v.reason, { path: ["reason"], message: "Укажите причину блокировки" });
export const adminUserPlatformRoleSchema = z.object({ platformRole: z.enum(PLATFORM_ROLES).nullable() });
export const adminMembershipRoleSchema = z.object({ roleId: z.uuid({ error: "Выберите роль" }) });

export const adminLogListSchema = z.object({
  source: z.enum(["admin", "organizations", "server"]).default("admin"),
  q,
  level: z.enum(["error", "warn"]).optional(),
  page,
  pageSize,
});

// ── ИИ-помощник ──

export const ASSISTANT_MODELS = [
  { value: "claude-opus-5-5", label: "Claude Opus 5.5 — точнее всего" },
  { value: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — быстрее и дешевле" },
  { value: "claude-haiku-5-5", label: "Claude Haiku 5.5 — самый быстрый и дешёвый" },
] as const;
export type AssistantModel = (typeof ASSISTANT_MODELS)[number]["value"];

/**
 * Провайдеры нейросети. Все, кроме Anthropic, говорят по OpenAI-совместимому протоколу (/chat/completions).
 * Ключи — только в apps/api/.env (keyEnv), в базе не хранятся.
 */
export const ASSISTANT_PROVIDERS = [
  // У Gemini — «плавающие» имена -latest: Google сам переводит их на актуальную версию, отключение старой версии не ломает помощника.
  { value: "gemini", label: "Google Gemini — бесплатный тариф", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY", defaultModel: "gemini-flash-lite-latest", defaultFallback: "gemini-flash-latest", free: true, keyUrl: "https://aistudio.google.com/apikey" },
  { value: "groq", label: "Groq — бесплатный тариф, очень быстрый", baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY", defaultModel: "llama-3.3-70b-versatile", defaultFallback: "", free: true, keyUrl: "https://console.groq.com/keys" },
  { value: "openrouter", label: "OpenRouter — модели с пометкой :free", baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY", defaultModel: "meta-llama/llama-3.3-70b-instruct:free", defaultFallback: "", free: true, keyUrl: "https://openrouter.ai/keys" },
  { value: "ollama", label: "Ollama — локально на этом компьютере, без интернета", baseUrl: "http://localhost:11434/v1", keyEnv: null, defaultModel: "qwen2.5:7b", defaultFallback: "", free: true, keyUrl: "https://ollama.com/download" },
  { value: "anthropic", label: "Anthropic Claude — платно, лучшее качество", baseUrl: null, keyEnv: "ANTHROPIC_API_KEY", defaultModel: "claude-opus-5-5", defaultFallback: "", free: false, keyUrl: "https://console.anthropic.com" },
  { value: "custom", label: "Другой OpenAI-совместимый сервис", baseUrl: null, keyEnv: "ASSISTANT_API_KEY", defaultModel: "", defaultFallback: "", free: false, keyUrl: null },
] as const;
export type AssistantProvider = (typeof ASSISTANT_PROVIDERS)[number]["value"];
export const assistantProvider = (v: AssistantProvider) => ASSISTANT_PROVIDERS.find((p) => p.value === v)!;

export const assistantChatSchema = z.object({
  conversationId: z.uuid().optional(),
  message: z.string({ error: "Напишите вопрос" }).trim().min(1, "Напишите вопрос").max(4000, "Слишком длинное сообщение — до 4000 символов"),
  /** Раздел интерфейса, откуда задан вопрос: помощник отвечает с учётом экрана. */
  page: z.string().trim().max(100).optional(),
});

export const adminAssistantListSchema = z.object({ q, page, pageSize });

// ── Чат с оператором поддержки ──

const supportText = z.string({ error: "Напишите сообщение" }).trim().min(1, "Напишите сообщение").max(4000, "Слишком длинное сообщение — до 4000 символов");

/** Пользователь зовёт оператора: из текущего диалога с ИИ (conversationId) или сразу с вопросом. */
export const supportRequestSchema = z.object({
  conversationId: z.uuid().optional(),
  message: supportText.optional(),
  page: z.string().trim().max(100).optional(),
});
export const supportMessageSchema = z.object({ message: supportText });
export const adminSupportListSchema = z.object({ q, status: z.enum(["active", "WAITING", "OPEN", "CLOSED", "all"]).default("active"), page, pageSize });

// ── Глобальные настройки ──

export const systemSettingsSchema = z.object({
  /** Можно ли регистрировать новые компании. */
  registrationOpen: z.boolean(),
  /** Новые компании попадают на модерацию (статус PENDING). */
  moderateNewOrganizations: z.boolean(),
  /** Длина пробного периода для новых компаний, дней. */
  trialDays: z.number().int().min(0).max(365),
  /** Объявление для всех пользователей (плашка в кабинете). Пусто — нет объявления. */
  announcement: z.string().trim().max(300),
  /** Тестовый ОФД: задержка ответа и доля отказов — для проверки офлайн-режима кассы. */
  ofdMock: z.object({ latencyMs: z.number().int().min(0).max(30_000), failRatePct: z.number().int().min(0).max(100) }),
  /** ИИ-помощник в кабинете и на кассе. */
  assistant: z
    .object({
    enabled: z.boolean(),
    provider: z.enum(ASSISTANT_PROVIDERS.map((p) => p.value) as [AssistantProvider, ...AssistantProvider[]]),
    model: z.string().trim().min(1, "Укажите модель").max(120).regex(/^[\w.:/@-]+$/, "Только латиница, цифры и . : / @ - _"),
    /** Запасная модель того же провайдера: отвечает, если основная перегружена (503) или упёрлась в лимит (429). Не для Claude — у него свой резерв. */
    fallbackModel: z.string().trim().max(120).regex(/^[\w.:/@-]*$/, "Только латиница, цифры и . : / @ - _"),
    /** Адрес сервиса для «Другой OpenAI-совместимый»: https://… или http://localhost… */
    baseUrl: z.string().trim().max(300).regex(/^(https:\/\/[^\s]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s]*)?)$/, "Адрес https://… или http://localhost…").or(z.literal("")),
    /** Глубина рассуждений. У современных моделей Claude вместо temperature. */
    effort: z.enum(["low", "medium", "high"]),
    maxTokens: z.number().int().min(256, "Не меньше 256").max(16_000, "Не больше 16 000"),
    /** Сообщений в сутки на одного пользователя. */
    dailyLimitPerUser: z.number().int().min(1).max(1000),
    /** Дополнительные инструкции администратора (добавляются к встроенной базе знаний о Kassa). */
    instructions: z.string().trim().max(8000, "До 8000 символов"),
  })
    .refine((a) => a.provider !== "anthropic" || ASSISTANT_MODELS.some((m) => m.value === a.model), { path: ["model"], message: "Для Anthropic выберите модель Claude из списка" })
    .refine((a) => a.provider !== "custom" || !!a.baseUrl, { path: ["baseUrl"], message: "Укажите адрес сервиса" }),
  /** Налоговые режимы РК: какие предлагать при регистрации и как подписывать. */
  taxRegimes: z.array(z.object({ value: z.enum(["GENERAL", "SIMPLIFIED", "SELF_EMPLOYED", "FARM"]), label: z.string().trim().min(3).max(120), enabled: z.boolean() })).length(4),
});
export type SystemSettings = z.infer<typeof systemSettingsSchema>;

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  registrationOpen: true,
  moderateNewOrganizations: false,
  trialDays: 30,
  announcement: "",
  ofdMock: { latencyMs: 0, failRatePct: 0 },
  assistant: { enabled: true, provider: "gemini", model: "gemini-flash-lite-latest", fallbackModel: "gemini-flash-latest", baseUrl: "", effort: "low", maxTokens: 4000, dailyLimitPerUser: 50, instructions: "" },
  taxRegimes: [
    { value: "GENERAL", label: "Общеустановленный режим", enabled: true },
    { value: "SIMPLIFIED", label: "СНР на основе упрощённой декларации", enabled: true },
    { value: "SELF_EMPLOYED", label: "СНР для самозанятых", enabled: true },
    { value: "FARM", label: "СНР для крестьянских и фермерских хозяйств", enabled: true },
  ],
};

export const okedSchema = z.object({
  code: z.string().trim().regex(/^\d{5}$/, "Код ОКЭД — 5 цифр"),
  name: z.string().trim().min(3, "Укажите название").max(300),
  isActive: z.boolean().default(true),
});

export type AdminOrgListInput = z.infer<typeof adminOrgListSchema>;
export type AdminUserListInput = z.infer<typeof adminUserListSchema>;
export type AdminLogListInput = z.infer<typeof adminLogListSchema>;
