export interface Product {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  price: number;
  stock: number;
  unit: string;
  category?: string;
}
/** Быстрые суммы наличных (в тиынах): ровно, затем ближайшие круглые купюры выше суммы. */
export function quickCash(due: number): number[] {
  const out = [due];
  for (const step of [50000, 100000, 200000, 500000, 1000000, 2000000]) {
    const v = Math.ceil(due / step) * step;
    if (v > due && !out.includes(v)) out.push(v);
    if (out.length >= 4) break;
  }
  return out;
}
/** Количество для API: положительное, не больше трёх знаков после запятой. */
export const validQty = (n: number) => Number.isFinite(n) && n > 0 && Math.abs(Math.round(n * 1000) - n * 1000) < 1e-7;
export interface CartLine {
  variantId: string;
  quantity: number;
}
export const parseMoney = (s: string): number | null => {
  const value = s.replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(value)) return null;
  const n = Math.round(Number(value) * 100);
  return Number.isSafeInteger(n) ? n : null;
};
export function scanProduct(lines: CartLine[], productId: string): CartLine[] {
  const found = lines.some((l) => l.variantId === productId);
  return found
    ? lines.map((l) =>
        l.variantId === productId
          ? { ...l, quantity: Math.round((l.quantity + 1) * 1000) / 1000 }
          : l,
      )
    : [...lines, { variantId: productId, quantity: 1 }];
}
export function cartTotals(
  lines: CartLine[],
  products: Product[],
  discountPct: number,
  bonusSpend = 0,
  received?: number,
) {
  const subtotal = lines.reduce(
    (s, l) =>
      s +
      Math.round(
        (products.find((p) => p.id === l.variantId)?.price ?? 0) * l.quantity,
      ),
    0,
  );
  const discount = Math.round((subtotal * discountPct) / 100);
  const total = subtotal - discount;
  const due = Math.max(0, total - bonusSpend);
  return {
    subtotal,
    discount,
    total,
    due,
    change: Math.max(0, (received ?? due) - due),
    shortfall: Math.max(0, due - (received ?? due)),
  };
}
