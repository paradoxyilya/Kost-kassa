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

/** Обновляет сессию по cookie. Параллельные вызовы склеиваются в один запрос. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= send("/auth/refresh", "POST", {})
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

// ── Типы ответов ──

export interface Me {
  user: { id: string; email: string; fullName: string; locale: string; twoFactorEnabled: boolean; hasPassword: boolean };
  organizations: { id: string; name: string; role: string; isOwner: boolean }[];
  organization: { id: string; name: string } | null;
  membership: { id: string; isOwner: boolean; position: string | null; role: { id: string; name: string }; permissions: string[] } | null;
  subscription: { plan: string; planName: string; status: string; trialDaysLeft: number | null; features: string[] } | null;
  needsOnboarding: boolean;
}

export type LoginResult = { twoFactorRequired: true; challengeToken: string } | { twoFactorRequired: false; accessToken: string; me: Me };
