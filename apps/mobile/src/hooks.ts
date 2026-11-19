import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiError } from "./core/api-client";
import { createDraftRepository, draftKey } from "./core/drafts";
import { useSession } from "./session";
export const drafts = createDraftRepository(AsyncStorage);
/**
 * Данные с сервера для экрана. С `cache: true` последний удачный ответ запоминается на телефоне:
 * без связи экран покажет его (флаг `offline`) — так касса открывается и продаёт без интернета.
 */
export function useResource<T>(path: string, enabled = true, options: { cache?: boolean } = {}) {
  const { client, me } = useSession();
  const [snapshot, setSnapshot] = useState<{ key: string; data: T } | null>(
      null,
    ),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(false),
    [offline, setOffline] = useState(false);
  const sequence = useRef(0);
  const key = `${client.server}:${me?.user.id}:${me?.organization?.id}:${path}`;
  const cacheKey = `kassa:cache:${key}`;
  const cache = !!options.cache;
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    if (!enabled) {
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await client.request<T>(path);
      if (seq === sequence.current) {
        setSnapshot({ key, data: result });
        setOffline(false);
      }
      if (cache) void drafts.save(cacheKey, result).catch(() => {});
    } catch (e) {
      if (seq !== sequence.current) return;
      setError(e);
      if (cache && e instanceof ApiError && e.status === 0) {
        const saved = await drafts.load<T | null>(cacheKey, null).catch(() => null);
        if (seq === sequence.current && saved !== null) {
          setSnapshot((cur) => (cur?.key === key ? cur : { key, data: saved }));
          setOffline(true);
        }
      }
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }, [client, path, enabled, key, cache, cacheKey]);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        sequence.current++;
      };
    }, [load]),
  );
  return {
    data: enabled && snapshot?.key === key ? snapshot.data : null,
    error,
    loading,
    offline,
    reload: load,
  };
}
export function useDraft<T>(kind: string, initial: T) {
  const { server, me } = useSession();
  const key = draftKey(
    kind,
    server,
    me?.user.id ?? "",
    me?.organization?.id ?? "",
  );
  const [value, setValue] = useState(initial),
    [ready, setReady] = useState(false),
    [error, setError] = useState<unknown>(null);
  const initialRef = useRef(initial);
  useEffect(() => {
    let live = true;
    setReady(false);
    drafts
      .load(key, initialRef.current)
      .then((v) => {
        if (live) {
          setValue(v);
          setReady(true);
        }
      })
      .catch((e) => {
        if (live) setError(e);
      });
    return () => {
      live = false;
    };
  }, [key]);
  const save = useCallback(
    async (next: T) => {
      await drafts.save(key, next);
      setValue(next);
    },
    [key],
  );
  const update = useCallback(
    (next: T) => {
      setValue(next);
      void drafts.save(key, next).catch(setError);
    },
    [key],
  );
  return { value, update, save, ready, error, key };
}
