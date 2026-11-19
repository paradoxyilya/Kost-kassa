import { CatalogService } from "../src/modules/products/catalog.service";

/**
 * Живая проверка Национального каталога (нужен интернет). В обычный прогон не входит:
 *   pnpm --filter @kassa/api exec jest --testRegex "live-spec" test/catalog.live-spec.ts
 */
describe("Национальный каталог (живой запрос)", () => {
  const catalog = new CatalogService();

  it("находит Coca-Cola 0,33 по GTIN 5449000000996", async () => {
    const items = await catalog.byBarcode("5449000000996");
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]).toMatchObject({ gtin: "5449000000996", source: "nct.gov.kz" });
    expect(items[0]!.name.toLowerCase()).toContain("coca");
    expect(items[0]!.ntin).toMatch(/^\d{13}$/);
  });

  it("ищет по названию", async () => {
    const items = await catalog.byName("вода питьевая");
    expect(items.length).toBeGreaterThan(0);
  });

  it("для несуществующего кода возвращает пустой список", async () => {
    expect(await catalog.byBarcode("0000000000017")).toEqual([]);
  });
});
