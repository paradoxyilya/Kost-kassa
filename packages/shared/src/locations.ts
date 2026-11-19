import { z } from "zod";
export const warehouseSchema = z.object({ name: z.string().trim().min(1).max(120), branchId: z.uuid() });
export const cashRegisterSchema = warehouseSchema.extend({ warehouseId: z.uuid(), registrationNumber: z.string().trim().max(100).optional(), serialNumber: z.string().trim().max(100).optional() });
