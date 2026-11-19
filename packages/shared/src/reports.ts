import { z } from "zod";
export const salesReportSchema = z.object({ from: z.iso.datetime(), to: z.iso.datetime(), branchId: z.uuid().optional(), group: z.enum(["products", "categories", "staff", "payments", "abc"]).default("products") }).refine(v => v.from < v.to, { path: ["to"], message: "Конец периода должен быть позже начала" });
export type SalesReportInput = z.infer<typeof salesReportSchema>;
export function csvCell(value: string | number | null): string {
  let text = value == null ? "" : String(value);
  if (typeof value === "string" && /^[\s]*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
