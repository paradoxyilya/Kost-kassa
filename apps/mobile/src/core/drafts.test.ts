import { createDraftRepository, draftKey } from "./drafts";
test("inventory draft survives a new repository instance and is isolated by company", async () => {
  const values = new Map<string, string>();
  const store = {
    getItem: async (k: string) => values.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      values.set(k, v);
    },
    removeItem: async (k: string) => {
      values.delete(k);
    },
  };
  const key = draftKey("inventory", "https://shop.kz", "user", "org");
  const first = createDraftRepository(store);
  await first.save(key, {
    warehouseId: "w",
    quantities: { water: "2.125", bread: "0" },
    uncertain: false,
  });
  const next = createDraftRepository(store);
  expect(await next.load(key, {})).toEqual({
    warehouseId: "w",
    quantities: { water: "2.125", bread: "0" },
    uncertain: false,
  });
  expect(
    await next.load(
      draftKey("inventory", "https://shop.kz", "user", "other"),
      null,
    ),
  ).toBeNull();
});
test("serializes writes so an older snapshot cannot overwrite the newest", async () => {
  let saved = "";
  const store = {
    getItem: async () => saved,
    setItem: async (_k: string, v: string) => {
      await new Promise((r) => setTimeout(r, v === "1" ? 10 : 0));
      saved = v;
    },
    removeItem: async () => {
      saved = "";
    },
  };
  const repo = createDraftRepository(store);
  await Promise.all([repo.save("key", 1), repo.save("key", 2)]);
  expect(await repo.load("key", 0)).toBe(2);
});
