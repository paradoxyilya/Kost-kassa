import { cartTotals, parseMoney, quickCash, scanProduct, validQty } from "./cart";
import { acceptScan, SAME_CODE_COOLDOWN_MS } from "../scanner-logic";
const product = {
  id: "water",
  name: "Water",
  sku: "1",
  barcode: "123",
  price: 29900,
  stock: 10,
  unit: "kg",
};
test("calculates fractional quantities, integer tiyn, discount, bonuses and change", () => {
  expect(
    cartTotals(
      [{ variantId: "water", quantity: 1.5 }],
      [product],
      10,
      1000,
      50000,
    ),
  ).toEqual({
    subtotal: 44850,
    discount: 4485,
    total: 40365,
    due: 39365,
    change: 10635,
    shortfall: 0,
  });
  expect(
    cartTotals([{ variantId: "water", quantity: 1 }], [product], 0, 0, 10000)
      .shortfall,
  ).toBe(19900);
  expect(parseMoney("1 200,50")).toBe(120050);
  expect(parseMoney("1.005")).toBeNull();
  expect(parseMoney("-5")).toBeNull();
});
test("each repeated scan adds one without duplicating the line", () => {
  let lines = scanProduct([], "water");
  lines = scanProduct(lines, "water");
  expect(lines).toEqual([{ variantId: "water", quantity: 2 }]);
});
test("quick cash: exact sum first, then the nearest round notes above it", () => {
  expect(quickCash(123400)).toEqual([123400, 150000, 200000, 500000]);
  expect(quickCash(500000)).toEqual([500000, 600000, 1000000, 2000000]);
});
test("quantity accepts up to three decimals", () => {
  expect(validQty(1.25)).toBe(true);
  expect(validQty(0.001)).toBe(true);
  expect(validQty(1.0005)).toBe(false);
  expect(validQty(0)).toBe(false);
});
test("camera sees the same code many times: it counts again only after a pause", () => {
  const t0 = 1_000_000;
  expect(acceptScan(null, "A", t0)).toBe(true);
  expect(acceptScan({ code: "A", at: t0 }, "A", t0 + 200)).toBe(false);
  expect(acceptScan({ code: "A", at: t0 }, "B", t0 + 200)).toBe(true);
  expect(acceptScan({ code: "A", at: t0 }, "A", t0 + SAME_CODE_COOLDOWN_MS)).toBe(true);
});
