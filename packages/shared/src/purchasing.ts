import { z } from "zod";
import { isValidBin } from "./schemas";

/** Закупки: поставщики, заказы поставщикам, приёмка, оплата. Суммы — в тиынах. */

const money = z.number({ error: "Укажите сумму" }).int().min(0, "Не может быть меньше нуля").max(100_000_000_000, "Слишком большая сумма");
const opt = (max: number) => z.string().trim().max(max, `До ${max} символов`).nullable().optional();

export const supplierSchema = z.object({
  name: z.string({ error: "Укажите название" }).trim().min(2, "Укажите название").max(200, "До 200 символов"),
  bin: z
    .string()
    .trim()
    .regex(/^\d{12}$/, "В БИН / ИИН должно быть 12 цифр")
    .refine(isValidBin, "БИН / ИИН не прошёл проверку контрольной цифры — проверьте опечатку")
    .nullable()
    .optional(),
  contactName: opt(120),
  phone: opt(30),
  email: z.email("Похоже, в адресе почты опечатка").nullable().optional(),
  address: opt(300),
  iban: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s/g, "").toUpperCase())
    .pipe(z.string().regex(/^KZ\d{2}[A-Z0-9]{16}$/, "IBAN в Казахстане: KZ и 18 знаков"))
    .nullable()
    .optional(),
  note: opt(1000),
});
export const updateSupplierSchema = supplierSchema.partial();

export const PURCHASE_ORDER_STATUSES = [
  { value: "DRAFT", label: "Черновик", tone: "neutral" },
  { value: "SENT", label: "Заказан", tone: "info" },
  { value: "PARTIALLY_RECEIVED", label: "Принят частично", tone: "warn" },
  { value: "RECEIVED", label: "Принят", tone: "ok" },
  { value: "CANCELLED", label: "Отменён", tone: "neutral" },
] as const;
export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number]["value"];

const qty = z.number({ error: "Укажите количество" }).positive("Количество больше нуля").max(1_000_000).multipleOf(0.001, "Не больше трёх знаков после запятой");

export const purchaseOrderSchema = z.object({
  supplierId: z.uuid({ error: "Выберите поставщика" }),
  warehouseId: z.uuid().optional(),
  expectedAt: z.iso.date({ error: "Дата в формате ГГГГ-ММ-ДД" }).nullable().optional(),
  comment: z.string().trim().max(500, "До 500 символов").nullable().optional(),
  items: z
    .array(z.object({ variantId: z.uuid({ error: "Неверный товар" }), quantity: qty, unitCost: money }))
    .min(1, "Добавьте хотя бы один товар")
    .max(500, "Не больше 500 позиций")
    .refine((rows) => new Set(rows.map((r) => r.variantId)).size === rows.length, "Товар указан в заказе дважды"),
});

export const purchaseReceiveSchema = z.object({
  items: z
    .array(z.object({ orderItemId: z.uuid(), quantity: qty, unitCost: money.optional() }))
    .min(1, "Укажите, что пришло")
    .max(500),
  comment: z.string().trim().max(500).optional(),
});

export const supplierPaymentSchema = z.object({
  amount: money.min(1, "Сумма больше нуля"),
  accountId: z.uuid({ error: "Выберите счёт" }),
  orderId: z.uuid().optional(),
  comment: z.string().trim().max(300, "До 300 символов").optional(),
});

export const purchaseListSchema = z.object({
  status: z.enum(["DRAFT", "SENT", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED", "OPEN"]).optional(),
  supplierId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type SupplierInput = z.infer<typeof supplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type PurchaseOrderInput = z.infer<typeof purchaseOrderSchema>;
export type PurchaseReceiveInput = z.infer<typeof purchaseReceiveSchema>;
export type SupplierPaymentInput = z.infer<typeof supplierPaymentSchema>;
export type PurchaseListInput = z.infer<typeof purchaseListSchema>;
