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
const bin = z.string().trim().regex(/^\d{12}$/, "В БИН / ИИН должно быть 12 цифр");

export const LOCALES = ["ru", "kk", "en"] as const;
export const localeSchema = z.enum(LOCALES);
export type Locale = z.infer<typeof localeSchema>;

export const requestCodeSchema = z.object({ email, locale: localeSchema.optional() });
export const verifyCodeSchema = z.object({ email, code: otp });
export const twoFactorLoginSchema = z.object({ challengeToken: z.string().min(10), code: otp });
export const totpCodeSchema = z.object({ code: otp });
export const refreshSchema = z.object({ refreshToken: z.string().min(20).optional() });
export const switchOrganizationSchema = z.object({ organizationId: uuid });
export const passwordLoginSchema = z.object({ email, password: z.string().min(1, "Введите пароль").max(200) });
export const setPasswordSchema = z.object({ password: z.string().min(10, "Пароль — не короче 10 символов").max(200) });

export const createOrganizationSchema = z.object({
  name: name("название компании"),
  fullName: name("ваше имя").optional(),
});

export const updateOrganizationSchema = z
  .object({
    name: name("название компании"),
    legalName: z.string().trim().max(200).nullable(),
    legalForm: z.enum(["TOO", "IP", "OTHER"]),
    bin: bin.nullable(),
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
