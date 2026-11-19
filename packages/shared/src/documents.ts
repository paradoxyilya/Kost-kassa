import { z } from "zod";
export const documentSchema = z.object({ type: z.enum(["INVOICE","WAYBILL","ACT","ESF","SNT"]), date: z.iso.date(), customerId: z.uuid(), items: z.array(z.object({ name: z.string().trim().min(1).max(200), unitName: z.string().trim().min(1).max(20).default("шт"), quantity: z.number().positive().max(100000).multipleOf(0.001), price: z.number().int().min(0).max(100_000_000_000) })).min(1).max(300) });
export const planRequestSchema = z.object({ plan: z.enum(["FREE","STANDARD","UNLIMITED"]) });
