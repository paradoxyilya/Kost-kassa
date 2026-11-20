// процент строкой ("12,5") -> bp (1250), или null если не число от 0 до max
export function percentToBp(v: string, max = 100): number | null {
  const t = v.trim().replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t);
  return n <= max ? Math.round(n * 100) : null;
}
// bp -> строка для поля: 1250 -> "12,5"
export const bpToPercent = (bp: number) => String(bp / 100).replace(".", ",");
