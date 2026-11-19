import { z } from "zod";
export const payrollSchema = z.object({ month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Укажите месяц") });
export const salarySchema = z.object({ baseSalary: z.number().int().min(0).max(100_000_000_000), salesPercentBp: z.number().int().min(0).max(10000) });
