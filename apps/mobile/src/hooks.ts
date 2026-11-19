import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createDraftRepository, draftKey } from "./core/drafts";
import { useSession } from "./session";
export const drafts = createDraftRepository(AsyncStorage);
export function useResource<T>(path: string, enabled = true) {
  const { client, me } = useSession();
  const [snapshot, setSnapshot] = useState<{ key: string; data: T } | null>(
      null,
    ),
    [error, setError] = useState<unknown>(null),
    [loading, setLoading] = useState(false);
  const sequence = useRef(0);
  const key = `${client.server}:${me?.organization?.id}:${path}`;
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
      if (seq === sequence.current) setSnapshot({ key, data: result });
    } catch (e) {
      if (seq === sequence.current) setError(e);
    } finally {
      if (seq === sequence.current) setLoading(false);
    }
  }, [client, path, enabled, key]);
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
