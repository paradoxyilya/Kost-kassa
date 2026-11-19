import React, {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { translate, type I18nKey, type Locale } from "@kassa/i18n";
import { ApiClient, ApiError, normalizeServer } from "./core/api-client";
import type { LoginResult, Me } from "./types";
const SERVER_KEY = "kassa.server",
  TOKEN_KEY = "kassa.session";
/**
 * Защищённое хранилище телефона (Keychain / Keystore). В веб-просмотре для разработки его нет —
 * там ключ лежит в sessionStorage вкладки и пропадает при её закрытии.
 */
const secure =
  Platform.OS === "web"
    ? {
        getItemAsync: async (k: string) => globalThis.sessionStorage?.getItem(k) ?? null,
        setItemAsync: async (k: string, v: string) => globalThis.sessionStorage?.setItem(k, v),
        deleteItemAsync: async (k: string) => globalThis.sessionStorage?.removeItem(k),
      }
    : SecureStore;
interface Session {
  me: Me | null;
  client: ApiClient;
  loading: boolean;
  /** Запуск не удался из-за сети: вход сохранён, нужно повторить. */
  offline: boolean;
  retry(): void;
  server: string;
  locale: Locale;
  organizationChosen: boolean;
  configureServer(value: string): Promise<void>;
  login(email: string, password: string): Promise<LoginResult>;
  twoFactor(challengeToken: string, code: string): Promise<void>;
  switchOrganization(id: string): Promise<void>;
  logout(): Promise<void>;
  reload(): Promise<void>;
  /** Принять свежий профиль из ответа сервера (после изменения имени, пароля, 2FA). */
  updateMe(me: Me): void;
  setLocale(locale: Locale): Promise<void>;
  can(code: string): boolean;
  t(key: I18nKey, vars?: Record<string, string | number>): string;
}
const Context = createContext<Session | null>(null);
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null),
    [server, setServer] = useState(""),
    [loading, setLoading] = useState(true),
    [offline, setOffline] = useState(false),
    [attempt, setAttempt] = useState(0),
    [organizationChosen, setChosen] = useState(false);
  const make = (url: string) =>
    new ApiClient(
      url,
      {
        async get() {
          const text = await secure.getItemAsync(TOKEN_KEY);
          if (!text) return null;
          try {
            const saved = JSON.parse(text);
            return saved.server === url ? (saved.refreshToken as string) : null;
          } catch {
            return null;
          }
        },
        async set(refreshToken) {
          await secure.setItemAsync(
            TOKEN_KEY,
            JSON.stringify({ server: url, refreshToken }),
          );
        },
        async remove() {
          await secure.deleteItemAsync(TOKEN_KEY);
        },
      },
      // Обёртка, а не сам fetch: в браузере fetch, вызванный не от window, падает с «Illegal invocation».
      (input, init) => fetch(input, init),
      () => {
        setMe(null);
        setChosen(false);
      },
    );
  const [client, setClient] = useState(() => make(""));
  const boot = useRef<number | null>(null);
  useEffect(() => {
    if (boot.current === attempt) return;
    boot.current = attempt;
    void (async () => {
      setLoading(true);
      setOffline(false);
      try {
        const url =
          (await AsyncStorage.getItem(SERVER_KEY)) ||
          process.env.EXPO_PUBLIC_API_URL ||
          "";
        if (!url) return;
        const normalized = normalizeServer(url),
          next = make(normalized);
        setServer(normalized);
        setClient(next);
        if (await next.refresh()) {
          const user = await next.request<Me>("/auth/me");
          setMe(user);
          setChosen(user.organizations.length <= 1 && !!user.organization);
        }
      } catch (e) {
        setMe(null);
        // Нет сети: ключ входа сохранён, показываем «Повторить», а не экран входа.
        if (e instanceof ApiError && e.code === "network") setOffline(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [attempt]);
  const accept = async (result: LoginResult) => {
    if (!result.twoFactorRequired) {
      await client.accept(result);
      setMe(result.me);
      setChosen(
        result.me.organizations.length <= 1 && !!result.me.organization,
      );
    }
  };
  // До входа — язык, выбранный на экране входа (или ru); после — язык из профиля.
  const [guestLocale, setGuestLocale] = useState<Locale>("ru");
  useEffect(() => {
    void AsyncStorage.getItem("kassa.locale").then((l) => {
      if (l === "kk" || l === "en" || l === "ru") setGuestLocale(l);
    });
  }, []);
  const locale: Locale =
    me?.user.locale === "kk" || me?.user.locale === "en" || me?.user.locale === "ru"
      ? me.user.locale
      : guestLocale;
  const value: Session = {
    me,
    client,
    server,
    loading,
    offline,
    retry: () => setAttempt((n) => n + 1),
    locale,
    organizationChosen,
    configureServer: async (value) => {
      const url = normalizeServer(value);
      setOffline(false);
      if (url !== server) {
        await client.clear();
        setMe(null);
        setChosen(false);
        await AsyncStorage.setItem(SERVER_KEY, url);
        setServer(url);
        setClient(make(url));
      }
    },
    login: async (email, password) => {
      const r = await client.request<LoginResult>("/auth/password", {
        body: { email, password },
        public: true,
      });
      await accept(r);
      return r;
    },
    twoFactor: async (challengeToken, code) => {
      const r = await client.request<LoginResult>("/auth/two-factor", {
        body: { challengeToken, code },
        public: true,
      });
      await accept(r);
    },
    reload: async () => setMe(await client.request<Me>("/auth/me")),
    updateMe: (next) => setMe(next),
    switchOrganization: async (id) => {
      const r = await client.request<{ accessToken: string; me: Me }>(
        "/auth/switch-organization",
        { body: { organizationId: id } },
      );
      await client.accept(r);
      setMe(r.me);
      setChosen(true);
    },
    logout: async () => {
      try {
        await client.logout();
      } finally {
        setMe(null);
        setChosen(false);
      }
    },
    setLocale: async (locale) => {
      setGuestLocale(locale);
      void AsyncStorage.setItem("kassa.locale", locale);
      if (!me) return;
      await client.request("/auth/me/locale", {
        method: "PATCH",
        body: { locale },
      });
      setMe((m) => (m ? { ...m, user: { ...m.user, locale } } : null));
    },
    can: (code) =>
      !!me?.membership &&
      (me.membership.isOwner || me.membership.permissions.includes(code)),
    t: (key, vars) => translate(locale, key, vars),
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("SessionProvider missing");
  return value;
}
