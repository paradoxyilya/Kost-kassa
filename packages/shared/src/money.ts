import { z } from "zod";
export const moneyAccountSchema = z.object({ name: z.string().trim().min(1).max(120), type: z.enum(["CASH", "BANK", "EWALLET"]), branchId: z.uuid().optional() });
export const moneyCategorySchema = z.object({ name: z.string().trim().min(1).max(120), direction: z.enum(["INCOME", "EXPENSE"]), activity: z.enum(["OPERATING", "INVESTING", "FINANCING"]).default("OPERATING") });
export const moneyOperationSchema = z.object({
  id: z.uuid(), type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]), accountId: z.uuid(), toAccountId: z.uuid().optional(), categoryId: z.uuid().optional(),
  amount: z.number().int().min(1).max(100_000_000_000), occurredAt: z.iso.datetime(), comment: z.string().trim().max(500).optional(),
}).superRefine((v, ctx) => {
  if (v.type === "TRANSFER" && (!v.toAccountId || v.toAccountId === v.accountId)) ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Выберите другой счёт" });
  if (v.type !== "TRANSFER" && !v.categoryId) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Выберите статью" });
});
export const moneyListSchema = z.object({
  from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), accountId: z.uuid().optional(), categoryId: z.uuid().optional(), type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]).optional(),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
}).refine(v => !v.from || !v.to || v.from < v.to, { message: "Конец периода должен быть позже начала", path: ["to"] });
export type MoneyOperationInput = z.infer<typeof moneyOperationSchema>;
export type MoneyListInput = z.infer<typeof moneyListSchema>;
