import { z } from "zod";

/** Касса: смены, чеки, внесения и изъятия. Суммы — в целых тиынах. */

const money = z.number({ error: "Укажите сумму" }).int("Сумма в тиынах — целое число").min(0, "Сумма не может быть отрицательной").max(100_000_000_000, "Слишком большая сумма");

/** Скидка на чек сверх этого процента требует права «Давать скидку вручную». */
export const POS_FREE_DISCOUNT_PCT = 20;

export const PAYMENT_METHODS = [
  { value: "CASH", label: "Наличные" },
  { value: "CARD", label: "Карта" },
  { value: "KASPI_QR", label: "Kaspi QR" },
] as const;
export type PosPaymentMethod = (typeof PAYMENT_METHODS)[number]["value"];

export const openShiftSchema = z.object({
  registerId: z.uuid({ error: "Выберите кассу" }),
  /** Наличные в ящике на начало смены. */
  openingCash: money.default(0),
});

export const closeShiftSchema = z.object({
  /** Фактически пересчитанные наличные. Не указано — считаем, что совпало с расчётом. */
  actualCash: money.optional(),
});

export const cashOperationSchema = z.object({
  type: z.enum(["CASH_IN", "CASH_OUT"]),
  amount: money.min(1, "Сумма должна быть больше нуля"),
  reason: z.string().trim().max(200, "До 200 символов").optional(),
});

export const createSaleSchema = z.object({
  /** id чека генерирует касса: повтор запроса с тем же id не создаёт второй чек. */
  id: z.uuid({ error: "Неверный идентификатор чека" }),
  registerId: z.uuid({ error: "Выберите кассу" }),
  items: z
    .array(
      z.object({
        variantId: z.uuid({ error: "Неверный товар" }),
        quantity: z.number().positive("Количество больше нуля").max(100_000).multipleOf(0.001, "Не больше трёх знаков после запятой"),
      }),
    )
    .min(1, "Чек пуст")
    .max(300, "Слишком много позиций в одном чеке"),
  discountPct: z.number().int().min(0).max(100).default(0),
  payments: z
    .array(z.object({ method: z.enum(["CASH", "CARD", "KASPI_QR"]), amount: money.min(1, "Сумма оплаты больше нуля") }))
    .min(1, "Укажите оплату")
    .max(3),
  /** Сколько наличных дал покупатель — для расчёта сдачи. Не указано — без сдачи. */
  cashReceived: money.optional(),
  /** Покупатель: бонусы начисляются ему, персональная скидка разрешена без права «скидка вручную». */
  customerId: z.uuid().optional(),
  /** Сколько бонусов списать (тиын, целые тенге). Остаток чека — деньгами. */
  bonusSpend: money.refine((v) => v % 100 === 0, "Бонусы — целые тенге").default(0),
  clientCreatedAt: z.iso.datetime().optional(),
});

export const salesListSchema = z.object({
  shiftId: z.uuid().optional(),
  period: z.enum(["today", "week", "month", "all"]).default("all"),
  type: z.enum(["SALE", "REFUND"]).optional(),
  /** Номер чека или название товара. */
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/** Возврат по чеку: какие позиции и сколько вернуть, как отдать деньги. */
export const refundSchema = z.object({
  /** id чека возврата генерирует касса — повтор не задваивает возврат. */
  id: z.uuid({ error: "Неверный идентификатор" }),
  registerId: z.uuid({ error: "Выберите кассу" }),
  items: z
    .array(z.object({ saleItemId: z.uuid(), quantity: z.number().positive("Количество больше нуля").max(100_000).multipleOf(0.001) }))
    .min(1, "Выберите, что вернуть")
    .max(300),
  method: z.enum(["CASH", "CARD", "KASPI_QR"]),
  reason: z.string().trim().max(200, "До 200 символов").optional(),
});
export type RefundInput = z.infer<typeof refundSchema>;

// ── Склад: приход, списание, ревизия ──

const qty = z.number({ error: "Укажите количество" }).max(1_000_000, "Слишком большое количество").multipleOf(0.001, "Не больше трёх знаков после запятой");
const docItems = <T extends z.ZodRawShape>(shape: T) =>
  z
    .array(z.object({ variantId: z.uuid({ error: "Неверный товар" }), ...shape }))
    .min(1, "Добавьте хотя бы один товар")
    .max(1000, "Не больше 1000 позиций в документе")
    .refine((rows) => new Set(rows.map((r) => (r as { variantId: string }).variantId)).size === rows.length, "Товар указан в документе дважды");

export const stockReceiptSchema = z.object({
  /** Склад; не указан — основной склад первого доступного филиала. */
  warehouseId: z.uuid().optional(),
  supplier: z.string().trim().max(200, "До 200 символов").optional(),
  comment: z.string().trim().max(500, "До 500 символов").optional(),
  items: docItems({ quantity: qty.positive("Количество больше нуля"), unitCost: money }),
});

export const stockWriteOffSchema = z.object({
  warehouseId: z.uuid().optional(),
  reason: z.string({ error: "Укажите причину" }).trim().min(3, "Укажите причину: порча, истёк срок, бой…").max(200, "До 200 символов"),
  items: docItems({ quantity: qty.positive("Количество больше нуля") }),
});

export const stockInventorySchema = z.object({
  warehouseId: z.uuid().optional(),
  comment: z.string().trim().max(500, "До 500 символов").optional(),
  /** Посчитанное количество. Ревизия меняет остаток только у перечисленных товаров. */
  items: docItems({ countedQty: qty.min(0, "Не может быть меньше нуля") }),
});

export const stockDocListSchema = z.object({
  type: z.enum(["RECEIPT", "WRITE_OFF", "INVENTORY", "TRANSFER"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type StockReceiptInput = z.infer<typeof stockReceiptSchema>;
export const stockTransferSchema = z.object({ id: z.uuid(), warehouseId: z.uuid(), targetWarehouseId: z.uuid(), comment: z.string().trim().max(500).optional(), items: docItems({ quantity: qty.positive() }) }).refine(v => v.warehouseId !== v.targetWarehouseId, { path: ["targetWarehouseId"], message: "Выберите другой склад" });
export type StockTransferInput = z.infer<typeof stockTransferSchema>;
export type StockWriteOffInput = z.infer<typeof stockWriteOffSchema>;
export type StockInventoryInput = z.infer<typeof stockInventorySchema>;
export type StockDocListInput = z.infer<typeof stockDocListSchema>;
export type SalesListInput = z.infer<typeof salesListSchema>;

export const dashboardSchema = z.object({
  period: z.enum(["today", "week", "month"]).default("today"),
  branchId: z.uuid().optional(),
});

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type CashOperationInput = z.infer<typeof cashOperationSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type DashboardInput = z.infer<typeof dashboardSchema>;

/** Итоги смены (X-отчёт — по открытой смене, Z-отчёт — снимок при закрытии). */
export interface ShiftTotals {
  receipts: number;
  /** Выручка за вычетом возвратов. */
  revenue: number;
  /** Продажи без учёта возвратов. */
  sales: number;
  refunds: number;
  refundTotal: number;
  /** Возвращено по способам оплаты. */
  refundByMethod: Record<PosPaymentMethod, number>;
  vat: number;
  discount: number;
  byMethod: Record<PosPaymentMethod, number>;
  cashIn: number;
  cashOut: number;
  change: number;
  openingCash: number;
  /** Наличные, которые должны быть в ящике. */
  expectedCash: number;
}
