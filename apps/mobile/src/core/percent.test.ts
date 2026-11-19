import { bpToPercent, percentToBp } from "./percent";

test("percent input becomes basis points; garbage and out-of-range values are rejected", () => {
  expect(percentToBp("16")).toBe(1600);
  expect(percentToBp("12,5")).toBe(1250);
  expect(percentToBp(" 0 ")).toBe(0);
  expect(percentToBp("100")).toBe(10000);
  expect(percentToBp("100,01")).toBeNull();
  expect(percentToBp("51", 50)).toBeNull();
  expect(percentToBp("")).toBeNull();
  expect(percentToBp("-5")).toBeNull();
  expect(percentToBp("1e2")).toBeNull();
  expect(percentToBp("12,345")).toBeNull();
  expect(bpToPercent(1250)).toBe("12,5");
  expect(bpToPercent(percentToBp("7,25")!)).toBe("7,25");
});
