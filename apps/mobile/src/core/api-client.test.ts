import { ApiClient, normalizeServer } from "./api-client";

test("clearing during refresh cannot restore a logged-out session", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const transport = jest.fn(async () => {
    await gate;
    return response(200, { accessToken: "new", refreshToken: "new-refresh" });
  }) as unknown as typeof fetch;
  const { client, store } = fixture(transport);
  const rotating = client.refresh();
  await Promise.resolve();
  const clearing = client.clear();
  release();
  await Promise.all([rotating, clearing]);
  expect(await store.get()).toBeNull();
  expect(await client.refresh()).toBe(false);
});
const response = (status: number, body: unknown) =>
  ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }) as Response;
function fixture(fetcher: typeof fetch, expired?: () => void) {
  let refresh: string | null = "refresh-old";
  const store = {
    get: jest.fn(async () => refresh),
    set: jest.fn(async (v: string) => {
      refresh = v;
    }),
    remove: jest.fn(async () => {
      refresh = null;
    }),
  };
  return { store, client: new ApiClient("https://shop.kz", store, fetcher, expired) };
}
test("coalesces parallel 401 responses into one rotation and retries once", async () => {
  let rotations = 0;
  const transport = jest.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/auth/refresh")) {
        rotations++;
        await new Promise((r) => setTimeout(r, 10));
        expect(JSON.parse(init!.body as string)).toEqual({
          refreshToken: "refresh-old",
        });
        return response(200, {
          accessToken: "new",
          refreshToken: "refresh-new",
        });
      }
      return response(
        (init?.headers as Record<string, string>).Authorization === "Bearer new"
          ? 200
          : 401,
        { message: "expired" },
      );
    },
  ) as unknown as typeof fetch;
  const { client, store } = fixture(transport);
  await client.accept({ accessToken: "old" });
  await Promise.all([
    client.request("/products"),
    client.request("/pos/registers"),
    client.request("/auth/me"),
  ]);
  expect(rotations).toBe(1);
  expect(await store.get()).toBe("refresh-new");
  expect(transport).toHaveBeenCalledTimes(7);
});
test("a delayed old 401 uses the new token without rotating again", async () => {
  let rotations = 0;
  const transport = jest.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/auth/refresh")) {
        rotations++;
        return response(200, {
          accessToken: "new",
          refreshToken: "new-refresh",
        });
      }
      const token = (init?.headers as Record<string, string>).Authorization;
      if (String(url).endsWith("/slow") && token === "Bearer old")
        await new Promise((r) => setTimeout(r, 30));
      return response(token === "Bearer new" ? 200 : 401, {});
    },
  ) as unknown as typeof fetch;
  const { client } = fixture(transport);
  await client.accept({ accessToken: "old" });
  await Promise.all([client.request("/fast"), client.request("/slow")]);
  expect(rotations).toBe(1);
});
// Без сети запрос, скорее всего, не дошёл до сервера — ключ цел. Удалять его значило бы
// выкидывать кассира из приложения при каждом запуске без интернета. Если же ответ потерялся
// после ротации, повтор ключа сервер встретит отказом и закроет только эту цепочку входа
// (этот телефон) — тот же результат, что и выход сразу.
test("keeps the refresh token and stays signed in when the server is unreachable", async () => {
  let online = false;
  const transport = jest.fn(async () => {
    if (!online) throw Error("network");
    return response(200, { accessToken: "new", refreshToken: "refresh-new" });
  }) as unknown as typeof fetch;
  const expired = jest.fn();
  const { client, store } = fixture(transport, expired);
  await expect(client.refresh()).rejects.toMatchObject({ code: "network" });
  expect(await store.get()).toBe("refresh-old");
  expect(expired).not.toHaveBeenCalled();
  online = true;
  expect(await client.refresh()).toBe(true);
  expect(await store.get()).toBe("refresh-new");
});
test("a rejected refresh signs out and forgets the token", async () => {
  const transport = jest.fn(async () => response(401, { code: "token_reused", message: "reused" })) as unknown as typeof fetch;
  const expired = jest.fn();
  const { client, store } = fixture(transport, expired);
  expect(await client.refresh()).toBe(false);
  expect(await store.get()).toBeNull();
  expect(expired).toHaveBeenCalledTimes(1);
});
test("retries a protected request at most once", async () => {
  const transport = jest.fn(async (url: string | URL | Request) =>
    String(url).endsWith("/auth/refresh")
      ? response(200, { accessToken: "new", refreshToken: "new-refresh" })
      : response(401, { message: "Нет доступа" }),
  ) as unknown as typeof fetch;
  const { client } = fixture(transport);
  await client.accept({ accessToken: "old" });
  await expect(client.request("/products")).rejects.toThrow("Нет доступа");
  expect(transport).toHaveBeenCalledTimes(3);
});
test("server must be a website origin, credentials are rejected", () => {
  expect(normalizeServer("http://192.168.1.10:3000/api")).toBe(
    "http://192.168.1.10:3000",
  );
  expect(() => normalizeServer("https://user:secret@shop.kz")).toThrow();
});
