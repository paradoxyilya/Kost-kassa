export interface TokenStore {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** Ошибки по полям формы: { phone: "Телефон занят" }. */
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}
export function normalizeServer(value: string): string {
  const url = new URL(value.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "" && url.pathname !== "/api")
  )
    throw new Error(
      "Укажите адрес сайта: https://example.kz или http://192.168.1.10:3000",
    );
  return url.origin;
}
export class ApiClient {
  private access: string | null = null;
  private refreshing: Promise<boolean> | null = null;
  private generation = 0;
  constructor(
    public server: string,
    private store: TokenStore,
    private transport: typeof fetch = (input, init) => fetch(input, init),
    private expired: () => void = () => {},
  ) {}
  async accept(pair: { accessToken: string; refreshToken?: string }) {
    if (pair.refreshToken) await this.store.set(pair.refreshToken);
    this.access = pair.accessToken;
  }
  private async send(
    path: string,
    method: string,
    body?: unknown,
    token = this.access,
    timeoutMs = 20000,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await this.transport(`${this.server}/api${path}`, {
        method,
        credentials: "omit",
        signal: controller.signal,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(
        0,
        "network",
        "Нет связи с сервером. Проверьте интернет. Корзина сохранена.",
      );
    } finally {
      clearTimeout(timer);
    }
  }
  refresh(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    const generation = this.generation;
    this.refreshing = (async () => {
      const token = await this.store.get();
      if (!token) return false;
      // A refresh is single-use. Remove it BEFORE sending: an interrupted rotation
      // must never replay a potentially consumed token after restarting the app.
      await this.store.remove();
      let response: Response;
      try {
        response = await this.send(
          "/auth/refresh",
          "POST",
          { refreshToken: token },
          null,
        );
      } catch (e) {
        // No connection: the request most likely never reached the server, so the token
        // is still valid. Keep it and stay signed in — a cashier opening the app without
        // internet must not be thrown out. (If the response was lost after the server
        // rotated it, the next refresh fails as before: no worse than signing out now.)
        if (generation === this.generation) await this.store.set(token);
        throw e;
      }
      try {
        const pair = await this.parse<{
          accessToken: string;
          refreshToken: string;
        }>(response);
        if (generation !== this.generation) return false;
        if (!pair.refreshToken || !pair.accessToken)
          throw new Error("Invalid token response");
        await this.accept(pair);
        return true;
      } catch {
        this.access = null;
        this.expired();
        return false;
      }
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }
  private async parse<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => ({}));
    if (!response.ok)
      throw new ApiError(
        response.status,
        data.code ?? "unknown",
        data.message ?? "Запрос не выполнен",
        data.fields && typeof data.fields === "object" ? data.fields : {},
      );
    return data as T;
  }
  async request<T>(
    path: string,
    options: { method?: string; body?: unknown; public?: boolean } = {},
  ): Promise<T> {
    return this.parse<T>(await this.exchange(path, options));
  }
  /**
   * Ответ как текст — для потока Server-Sent Events (ИИ-помощник). В React Native fetch
   * не отдаёт поток по кусочкам, поэтому ответ читается целиком, когда сервер его закончит.
   */
  async requestText(
    path: string,
    options: { method?: string; body?: unknown; timeoutMs?: number } = {},
  ): Promise<string> {
    const response = await this.exchange(path, options);
    if (!response.ok) return this.parse<never>(response);
    return response.text();
  }
  private async exchange(
    path: string,
    options: { method?: string; body?: unknown; public?: boolean; timeoutMs?: number },
  ): Promise<Response> {
    const token = this.access,
      generation = this.generation;
    const method =
      options.method ?? (options.body === undefined ? "GET" : "POST");
    let response = await this.send(
      path,
      method,
      options.body,
      options.public ? null : token,
      options.timeoutMs,
    );
    if (
      response.status === 401 &&
      !options.public &&
      token &&
      generation === this.generation
    ) {
      // Another request may already have rotated this access token.
      const ok =
        (this.access !== token && this.access !== null) ||
        (await this.refresh()); // network error propagates as ApiError(0, "network")
      if (ok && generation === this.generation)
        response = await this.send(path, method, options.body, this.access, options.timeoutMs);
      else
        throw new ApiError(
          401,
          "session_expired",
          "Войдите снова. Обновление сессии не удалось.",
        );
    }
    return response;
  }
  async clear() {
    this.generation++;
    if (this.refreshing) await this.refreshing;
    this.access = null;
    await this.store.remove();
  }
  async logout() {
    if (this.refreshing) await this.refreshing;
    try {
      if (this.access) await this.request("/auth/logout", { method: "POST" });
    } finally {
      await this.clear();
    }
  }
}
