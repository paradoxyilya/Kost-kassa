/** Клиент API: access-токен живёт в памяти, refresh — в httpOnly-cookie. */

// По умолчанию запросы идут на тот же домен и проксируются на API (см. rewrites в next.config.ts).
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

async function send(path: string, method: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(API_URL + path, {
      method,
      credentials: "include",
      headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network", "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const { code = "unknown", message = "Запрос не выполнен. Попробуйте ещё раз.", fields, ...extra } = data as Record<string, any>;
    throw new ApiError(res.status, code, message, fields, extra);
  }
  return data as T;
}

/**
 * Refresh-токен одноразовый, а cookie с ним общая для всех вкладок. Если две вкладки обновят сессию
 * одновременно, вторая предъявит уже использованный токен — сервер примет это за кражу и завершит сессию
 * везде. Поэтому обновление идёт под общей для вкладок блокировкой (Web Locks): вторая вкладка ждёт и
 * отправляет уже новую cookie.
 */
async function refreshRequest(): Promise<Response> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (!locks) return send("/auth/refresh", "POST", {});
  return await locks.request("kassa:auth-refresh", () => send("/auth/refresh", "POST", {}));
}

/** Обновляет сессию по cookie. Параллельные вызовы склеиваются в один запрос, вкладки — по очереди. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= refreshRequest()
    .then(async (res) => {
      if (!res.ok) return false;
      accessToken = ((await res.json()) as { accessToken: string }).accessToken;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined ? "POST" : "GET");
  let res = await send(path, method, opts.body);
  if (res.status === 401 && accessToken && !path.startsWith("/auth/refresh")) {
    const peek = (await res.clone().json().catch(() => ({}))) as { code?: string };
    if (peek.code === "unauthorized" && (await refreshSession())) res = await send(path, method, opts.body);
  }
  return parse<T>(res);
}

/**
 * POST с ответом Server-Sent Events (ИИ-помощник). Каждое событие `event: X / data: JSON` передаётся в onEvent.
 * Ошибки до начала потока (лимит, валидация) приходят обычным JSON и бросаются как ApiError.
 */
export async function apiStream(path: string, body: unknown, onEvent: (event: string, data: any) => void, signal?: AbortSignal): Promise<void> {
  const post = () =>
    fetch(API_URL + path, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify(body),
      signal,
    });
  let res: Response;
  try {
    res = await post();
    if (res.status === 401 && accessToken && (await refreshSession())) res = await post();
  } catch (e) {
    if (signal?.aborted) return;
    throw new ApiError(0, "network", "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
  }
  if (!res.ok || !res.headers.get("content-type")?.includes("text/event-stream") || !res.body) {
    await parse(res);
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut: number;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        const event = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (event && data) onEvent(event, JSON.parse(data));
      }
    }
  } catch (e) {
    if (!signal?.aborted) throw new ApiError(0, "network", "Связь прервалась. Попробуйте ещё раз.");
  }
}

// ── Типы ответов ──

export interface Me {
  user: { id: string; email: string; fullName: string; locale: string; twoFactorEnabled: boolean; hasPassword: boolean; platformRole: "SUPERADMIN" | null };
  organizations: { id: string; name: string; role: string; isOwner: boolean }[];
  organization: { id: string; name: string; status: "ACTIVE" | "PENDING" | "BLOCKED"; statusReason: string | null } | null;
  announcement: string | null;
  membership: { id: string; isOwner: boolean; position: string | null; role: { id: string; name: string }; permissions: string[] } | null;
  subscription: { plan: string; planName: string; status: string; trialDaysLeft: number | null; features: string[] } | null;
  needsOnboarding: boolean;
}

export type LoginResult = { twoFactorRequired: true; challengeToken: string } | { twoFactorRequired: false; accessToken: string; me: Me };
