export interface DraftStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
export const draftKey = (
  kind: string,
  server: string,
  user: string,
  org: string,
) => `kassa:${kind}:${encodeURIComponent(server)}:${user}:${org}`;
export function createDraftRepository(store: DraftStore) {
  const writes = new Map<string, Promise<void>>();
  return {
    async load<T>(key: string, fallback: T): Promise<T> {
      await writes.get(key);
      const value = await store.getItem(key);
      if (!value) return fallback;
      try {
        return JSON.parse(value) as T;
      } catch {
        return fallback;
      }
    },
    save<T>(key: string, value: T): Promise<void> {
      const json = JSON.stringify(value);
      const pending = (writes.get(key) ?? Promise.resolve())
        .catch(() => {})
        .then(() => store.setItem(key, json));
      writes.set(key, pending);
      return pending;
    },
    async remove(key: string) {
      await writes.get(key);
      await store.removeItem(key);
    },
  };
}
