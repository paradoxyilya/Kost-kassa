import { z } from "zod";
export const serviceOrderSchema = z.object({
  customerId: z.uuid(), warehouseId: z.uuid(), assigneeId: z.uuid().optional(), itemName: z.string().trim().min(1).max(200), problem: z.string().trim().max(1000).optional(),
  items: z.array(z.object({ variantId: z.uuid(), quantity: z.number().positive().max(100000).multipleOf(0.001) })).min(1).max(300).refine(v => new Set(v.map(i => i.variantId)).size === v.length, "Товар указан дважды"),
});
export const orderStatusSchema = z.object({ status: z.enum(["NEW", "IN_PROGRESS", "WAITING_PARTS", "READY", "CANCELLED"]), comment: z.string().trim().max(1000).optional() });
export const orderPrepaySchema = z.object({ id: z.uuid(), accountId: z.uuid(), amount: z.number().int().min(1).max(100_000_000_000) });
export const orderIssueSchema = z.object({ id: z.uuid(), registerId: z.uuid(), method: z.enum(["CASH", "CARD", "KASPI_QR"]) });
