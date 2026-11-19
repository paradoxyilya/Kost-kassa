import { z } from "zod";
import { isValidBin, phoneSchema } from "./schemas";

/**
 * Клиенты и бонусная программа. 1 бонус = 1 ₸; храним в тиынах, как деньги.
 * Начисление — процент от оплаченного деньгами (без части, оплаченной бонусами).
 */

const opt = (max: number) => z.string().trim().max(max, `До ${max} символов`).nullable().optional();

export const customerSchema = z.object({
  type: z.enum(["PERSON", "COMPANY"]).default("PERSON"),
  fullName: z.string({ error: "Укажите имя" }).trim().min(2, "Укажите имя или название").max(200, "До 200 символов"),
  phone: phoneSchema.nullable().optional(),
  email: z.email("Похоже, в адресе почты опечатка").nullable().optional(),
  bin: z.string().trim().regex(/^\d{12}$/, "В БИН / ИИН должно быть 12 цифр").refine(isValidBin, "БИН / ИИН не прошёл проверку контрольной цифры").nullable().optional(),
  birthday: z.iso.date({ error: "Дата в формате ГГГГ-ММ-ДД" }).nullable().optional(),
  cardNumber: z.string().trim().regex(/^[0-9A-Za-z-]{4,32}$/, "Номер карты — 4–32 символа: цифры, латиница, дефис").nullable().optional(),
  /** Персональная скидка, базисные пункты (500 = 5 %). */
  discountBp: z.number().int().min(0).max(5000, "Не больше 50 %").default(0),
  marketingConsent: z.boolean().default(false),
  note: opt(1000),
});
export const updateCustomerSchema = customerSchema.partial();

export const customerListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["recent", "spent", "name", "bonus"]).default("recent"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const bonusAdjustSchema = z.object({
  /** Со знаком: + начислить, − списать. Целые тенге (в тиынах кратно 100). */
  amount: z.number().int().refine((v) => v !== 0, "Сумма не может быть нулевой").refine((v) => v % 100 === 0, "Бонусы — целые тенге").refine((v) => Math.abs(v) <= 100_000_000, "Слишком большая сумма"),
  comment: z.string({ error: "Укажите причину" }).trim().min(3, "Укажите причину — она попадёт в историю бонусов").max(200),
});

export const bonusSettingsSchema = z.object({
  /** Сколько процентов от оплаченного деньгами начислять. 0 — программа выключена. */
  bonusEarnBp: z.number().int().min(0).max(5000, "Не больше 50 %"),
  /** Какую долю чека можно оплатить бонусами. */
  bonusMaxSpendBp: z.number().int().min(0).max(9900, "Не больше 99 % — хотя бы часть чека оплачивается деньгами"),
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
export type CustomerListInput = z.infer<typeof customerListSchema>;
export type BonusAdjustInput = z.infer<typeof bonusAdjustSchema>;
export type BonusSettingsInput = z.infer<typeof bonusSettingsSchema>;

/** Сколько бонусов можно списать в чеке: не больше баланса и доли чека, целыми тенге. */
export function maxBonusSpend(total: number, balance: number, maxSpendBp: number): number {
  const cap = Math.min(Math.floor((total * maxSpendBp) / 10_000), balance, Math.max(total - 100, 0));
  return Math.max(Math.floor(cap / 100) * 100, 0);
}

/** Сколько бонусов начислить: процент от оплаченного деньгами, целыми тенге вниз. */
export function bonusToEarn(paidMoney: number, earnBp: number): number {
  return Math.floor((paidMoney * earnBp) / 10_000 / 100) * 100;
}
