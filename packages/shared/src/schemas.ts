import { z } from "zod";

/** Схемы валидации — одни и те же на клиенте (формы) и на сервере (DTO). */

const email = z
  .string({ error: "Укажите почту" })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "Похоже, в адресе почты опечатка" }).max(254));

const otp = z.string().trim().regex(/^\d{6}$/, "Код состоит из 6 цифр");
const name = (label: string) => z.string({ error: `Укажите ${label}` }).trim().min(2, `Укажите ${label}`).max(120, "Слишком длинно — до 120 символов");
const uuid = z.uuid({ error: "Некорректный идентификатор" });
const bin = z.string({ error: "Укажите ИИН / БИН" }).trim().regex(/^\d{12}$/, "В БИН / ИИН должно быть 12 цифр");

/** Контрольный разряд ИИН / БИН (алгоритм КГД): веса 1…11, при остатке 10 — веса 3…11, 1, 2. */
export function isValidBin(value: string): boolean {
  if (!/^\d{12}$/.test(value)) return false;
  const d = value.split("").map(Number);
  const sum = (w: number[]) => w.reduce((s, k, i) => s + k * d[i]!, 0) % 11;
  let check = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (check === 10) check = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
  return check !== 10 && check === d[11];
}

const checkedBin = bin.refine(isValidBin, "ИИН / БИН с ошибкой: не сходится контрольная цифра");

/** Телефон Казахстана → E.164 (+7XXXXXXXXXX). Принимает «8 701 …», «+7 (701) …». */
export const phoneSchema = z
  .string({ error: "Укажите телефон" })
  .trim()
  .transform((v) => v.replace(/[\s()\-]/g, ""))
  .transform((v) => (/^8\d{10}$/.test(v) ? "+7" + v.slice(1) : /^7\d{10}$/.test(v) ? "+" + v : v))
  .pipe(z.string().regex(/^\+7\d{10}$/, "Телефон в формате +7 700 000 00 00"));

const COMMON_PASSWORDS = ["password", "qwerty", "123456", "1234567890", "qwertyuiop", "11111111", "kassa", "admin", "пароль", "йцукен", "iloveyou", "letmein", "welcome", "abc123"];

/** Правила пароля: длина, буквы и цифры, не из списка популярных, не совпадает с почтой. */
export const passwordSchema = z
  .string({ error: "Придумайте пароль" })
  .min(10, "Пароль — не короче 10 символов")
  .max(200, "Пароль — не длиннее 200 символов")
  .refine((v) => /\p{L}/u.test(v) && /\d/.test(v), "Нужны и буквы, и цифры")
  .refine((v) => new Set(v.toLowerCase()).size >= 5, "Слишком однообразный пароль")
  .refine((v) => !COMMON_PASSWORDS.some((c) => v.toLowerCase().includes(c) && v.length < c.length + 6), "Этот пароль слишком легко подобрать");

export const TAX_REGIMES = [
  { value: "GENERAL", label: "Общеустановленный режим" },
  { value: "SIMPLIFIED", label: "СНР на основе упрощённой декларации" },
  { value: "SELF_EMPLOYED", label: "СНР для самозанятых" },
  { value: "FARM", label: "СНР для крестьянских и фермерских хозяйств" },
] as const;
export const taxRegimeSchema = z.enum(["GENERAL", "SIMPLIFIED", "SELF_EMPLOYED", "FARM"], { error: "Выберите режим налогообложения" });

export const LOCALES = ["ru", "kk", "en"] as const;
export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;
export const setLocaleSchema = z.object({ locale: localeSchema });

const captchaToken = z.string({ error: "Подтвердите, что вы не робот" }).min(1, "Подтвердите, что вы не робот").max(4000);

export const requestCodeSchema = z.object({ email, locale: localeSchema.optional(), captchaToken: captchaToken.optional() });

/** Регистрация компании: владелец, пароль, реквизиты. Поле website — ловушка для ботов, человек его не видит. */
export const registerSchema = z
  .object({
    fullName: name("ФИО"),
    phone: phoneSchema,
    email,
    password: passwordSchema,
    companyName: name("название компании"),
    bin: checkedBin,
    address: z.string({ error: "Укажите юридический адрес" }).trim().min(5, "Укажите юридический адрес").max(300, "Слишком длинно — до 300 символов"),
    taxRegime: taxRegimeSchema,
    oked: z.string().trim().max(320, "Слишком длинно — до 320 символов").optional(),
    vatSeries: z.string().trim().regex(/^\d{0,5}$/, "Серия — до 5 цифр").optional(),
    vatNumber: z.string().trim().regex(/^\d{0,7}$/, "Номер — до 7 цифр").optional(),
    vatRateBp: z.number().int().min(0, "Ставка не может быть отрицательной").max(10000, "Ставка не больше 100 %").optional(),
    locale: localeSchema.optional(),
    captchaToken,
    website: z.string().max(200).optional(),
  })
  .refine((v) => !v.password.toLowerCase().includes(v.email.split("@")[0]!.toLowerCase()) || v.email.split("@")[0]!.length < 4, { path: ["password"], message: "Пароль не должен содержать вашу почту" })
  .refine((v) => (!v.vatSeries && !v.vatNumber) || (!!v.vatSeries && !!v.vatNumber), { path: ["vatNumber"], message: "Укажите и серию, и номер свидетельства по НДС" });

export const registerConfirmSchema = z.object({ email, code: otp });

/** Восстановление пароля: шаг 1 — код на почту (с капчей), шаг 2 — код и новый пароль. */
export const forgotPasswordSchema = z.object({ email, captchaToken, locale: localeSchema.optional() });
export const resetPasswordSchema = z
  .object({ email, code: otp, password: passwordSchema })
  .refine((v) => !v.password.toLowerCase().includes(v.email.split("@")[0]!.toLowerCase()) || v.email.split("@")[0]!.length < 4, { path: ["password"], message: "Пароль не должен содержать вашу почту" });

// ── Товары ──

export const barcodeSchema = z.string().trim().regex(/^[0-9A-Za-z\-]{4,32}$/, "Штрихкод — 4–32 символа: цифры, латиница, дефис");
export const gtinSchema = z.string().trim().regex(/^\d{8,14}$/, "Штрихкод товара — от 8 до 14 цифр");
const money = (label: string) => z.number({ error: `Укажите ${label}` }).int().min(0, `${label[0]!.toUpperCase() + label.slice(1)} не может быть меньше нуля`).max(100_000_000_00, "Слишком большая сумма");

export const createProductSchema = z.object({
  name: z.string({ error: "Укажите название" }).trim().min(2, "Укажите название").max(200, "Слишком длинно — до 200 символов"),
  barcode: barcodeSchema.optional(),
  ntin: z.string().trim().regex(/^\d{13}$/, "NTIN — 13 цифр").optional(),
  unit: z.string().trim().max(10).default("шт"),
  category: z.string().trim().max(80).optional(),
  price: money("цену"),
  purchasePrice: money("себестоимость").default(0),
  quantity: z.number().min(0, "Остаток не может быть отрицательным").max(1_000_000).default(0),
  minStock: z.number().min(0).max(1_000_000).optional(),
});

/**
 * Изменение карточки товара. Передаются только меняемые поля; null — очистить (штрихкод, NTIN, категория, мин. остаток).
 * Остаток здесь не меняется — для этого приход, списание или ревизия.
 */
export const updateProductSchema = z
  .object({
    name: createProductSchema.shape.name,
    barcode: barcodeSchema.nullable(),
    ntin: z.string().trim().regex(/^\d{13}$/, "NTIN — 13 цифр").nullable(),
    unit: z.string().trim().min(1).max(10),
    category: z.string().trim().max(80).nullable(),
    price: money("цену"),
    purchasePrice: money("себестоимость"),
    minStock: z.number().min(0).max(1_000_000).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Нечего сохранять");
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const sampleProductsSchema =z.object({ set: z.enum(["grocery"]).default("grocery") });

export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
/** createAccount: true — человек подтвердил, что хочет новый аккаунт на этот адрес (иначе на незнакомый адрес вход не создаёт аккаунт). */
export const verifyCodeSchema = z.object({ email, code: otp, createAccount: z.boolean().optional() });
export const twoFactorLoginSchema = z.object({ challengeToken: z.string().min(10), code: otp });
export const totpCodeSchema = z.object({ code: otp });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).optional() });
export const switchOrganizationSchema = z.object({ organizationId: uuid });
export const passwordLoginSchema = z.object({ email, password: z.string().min(1, "Введите пароль").max(200) });
/** Новый пароль. Если пароль уже был — нужен текущий: чужой человек с открытым приложением не сменит его. */
export const setPasswordSchema = z.object({ password: passwordSchema, currentPassword: z.string().max(200).optional() });
/** Личные данные в профиле. Почта меняется только через поддержку — по ней входят. */
export const updateProfileSchema = z.object({
  fullName: name("ваше имя").optional(),
  phone: phoneSchema.nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const createOrganizationSchema = z.object({
  name: name("название компании"),
  fullName: name("ваше имя").optional(),
});

export const updateOrganizationSchema = z
  .object({
    name: name("название компании"),
    legalName: z.string().trim().max(200).nullable(),
    legalForm: z.enum(["TOO", "IP", "OTHER"]),
    bin: checkedBin.nullable(),
    taxRegime: taxRegimeSchema.nullable(),
    okedCode: z.string().trim().max(320).nullable(),
    vatSeries: z.string().trim().regex(/^\d{0,5}$/, "Серия — до 5 цифр").nullable(),
    vatNumber: z.string().trim().regex(/^\d{0,7}$/, "Номер — до 7 цифр").nullable(),
    address: z.string().trim().max(300).nullable(),
    phone: z.string().trim().max(20).nullable(),
    email: email.nullable(),
    isVatPayer: z.boolean(),
    vatRateBp: z.number().int().min(0, "Ставка не может быть отрицательной").max(10000, "Ставка не больше 100 %"),
    defaultLocale: localeSchema,
    costingMethod: z.enum(["AVERAGE", "FIFO"]),
  })
  .partial();

export const branchSchema = z.object({
  name: name("название филиала"),
  address: z.string().trim().max(300).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
});

export const roleSchema = z.object({
  name: name("название роли"),
  permissions: z.array(z.string().max(80)).max(200),
});

export const inviteStaffSchema = z.object({
  email,
  fullName: name("имя сотрудника"),
  roleId: uuid,
  position: z.string().trim().max(120).nullable().optional(),
  allBranches: z.boolean().default(false),
  branchIds: z.array(uuid).max(100).default([]),
});

export const updateStaffSchema = z
  .object({
    roleId: uuid,
    position: z.string().trim().max(120).nullable(),
    status: z.enum(["ACTIVE", "SUSPENDED"]),
    allBranches: z.boolean(),
    branchIds: z.array(uuid).max(100),
    baseSalary: z.number().int().min(0),
    salesPercentBp: z.number().int().min(0).max(10000),
    serviceOrderPercentBp: z.number().int().min(0).max(10000),
  })
  .partial();

export type RequestCodeInput = z.infer<typeof requestCodeSchema>;
export type VerifyCodeInput = z.infer<typeof verifyCodeSchema>;
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type BranchInput = z.infer<typeof branchSchema>;
export type RoleInput = z.infer<typeof roleSchema>;
export type InviteStaffInput = z.infer<typeof inviteStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
