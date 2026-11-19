/** % строкой («12,5») → базисные пункты (1250) или null, если это не число от 0 до max. */
export function percentToBp(v: string, max = 100): number | null {
  const t = v.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? Math.round(n * 100) : null;
}
/** Базисные пункты → строка для поля: 1250 → «12,5». */
export const bpToPercent = (bp: number) => String(bp / 100).replace(".", ",");
