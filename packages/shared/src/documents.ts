import { z } from "zod";

// код ТН ВЭД ЕАЭС: 4-10 цифр. для СНТ обязателен у каждой строки
const tnved = z.string().trim().regex(/^\d{4,10}$/, "Код ТН ВЭД — от 4 до 10 цифр");

export const documentSchema = z
  .object({
    type: z.enum(["INVOICE", "WAYBILL", "ACT", "ESF", "SNT"]),
    date: z.iso.date(),
    customerId: z.uuid(),
    items: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(200),
          unitName: z.string().trim().min(1).max(20).default("шт"),
          quantity: z.number().positive().max(100000).multipleOf(0.001),
          price: z.number().int().min(0).max(100_000_000_000),
          tnvedCode: tnved.optional(),
        }),
      )
      .min(1)
      .max(300),
  })
  .superRefine((d, ctx) => {
    if (d.type !== "SNT") return;
    d.items.forEach((i, n) => {
      if (!i.tnvedCode) ctx.addIssue({ code: "custom", path: ["items", n, "tnvedCode"], message: `Для СНТ укажите код ТН ВЭД в строке ${n + 1}` });
    });
  });
export const planRequestSchema = z.object({ plan: z.enum(["FREE", "STANDARD", "UNLIMITED"]) });
