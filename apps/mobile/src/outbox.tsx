/**
 * Офлайн-продажи: очередь неотправленных чеков на телефоне и их фоновая отправка.
 * Очередь хранится в AsyncStorage отдельно для сервера, пользователя и компании и переживает
 * перезапуск приложения. Отправка — при запуске, при возврате в приложение, раз в 30 с,
 * пока очередь не пуста, и по кнопке «Отправить сейчас».
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import type { CreateSaleInput } from "@kassa/shared";
import { draftKey } from "./core/drafts";
import { enqueue, flush as flushQueue, type OutboxItem } from "./core/outbox";
import { drafts } from "./hooks";
import { useSession } from "./session";

export type SaleOutboxItem = OutboxItem<CreateSaleInput>;
interface OutboxValue {
  items: SaleOutboxItem[];
  syncing: boolean;
  /** Время последней удачной отправки — чтобы экраны могли обновить остатки и смену. */
  lastSentAt: number;
  add(body: CreateSaleInput, total: number): Promise<void>;
  sync(): Promise<void>;
  remove(id: string): Promise<void>;
}
const OutboxContext = createContext<OutboxValue | null>(null);
const RETRY_MS = 30_000;

export function OutboxProvider({ children }: { children: React.ReactNode }) {
  const { client, server, me } = useSession();
  const key = draftKey("outbox", server, me?.user.id ?? "", me?.organization?.id ?? "");
  const [items, setItems] = useState<SaleOutboxItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSentAt, setLastSentAt] = useState(0);
  const listRef = useRef<SaleOutboxItem[]>([]);
  const running = useRef(false);
  const keyRef = useRef(key);
  keyRef.current = key;

  const commit = useCallback(async (k: string, next: SaleOutboxItem[]) => {
    await drafts.save(k, next);
    if (k === keyRef.current) {
      listRef.current = next;
      setItems(next);
    }
  }, []);

  useEffect(() => {
    let live = true;
    listRef.current = [];
    setItems([]);
    if (!me?.organization) return;
    void drafts.load<SaleOutboxItem[]>(key, []).then((list) => {
      if (!live) return;
      listRef.current = list;
      setItems(list);
    });
    return () => {
      live = false;
    };
  }, [key, me?.organization]);

  const sync = useCallback(async () => {
    const k = keyRef.current;
    if (running.current || !listRef.current.some((x) => !x.failed)) return;
    running.current = true;
    setSyncing(true);
    try {
      const snapshot = listRef.current;
      const r = await flushQueue(snapshot, (body) => client.request("/pos/sales", { body }));
      // Пока шла отправка, кассир мог пробить новые чеки офлайн или удалить отклонённый —
      // сохраняем остаток с учётом этих изменений.
      const before = new Set(snapshot.map((x) => x.id));
      const now = new Set(listRef.current.map((x) => x.id));
      const added = listRef.current.filter((x) => !before.has(x.id));
      if (k === keyRef.current) await commit(k, [...r.list.filter((x) => now.has(x.id)), ...added]);
      if (r.sent) setLastSentAt(Date.now());
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [client, commit]);

  const add = useCallback(
    async (body: CreateSaleInput, total: number) => {
      await commit(keyRef.current, enqueue(listRef.current, { id: body.id, body, total, createdAt: body.clientCreatedAt }));
    },
    [commit],
  );

  const remove = useCallback(async (id: string) => commit(keyRef.current, listRef.current.filter((x) => x.id !== id)), [commit]);

  const pending = items.some((x) => !x.failed);
  useEffect(() => {
    if (!pending) return;
    void sync();
    const timer = setInterval(() => void sync(), RETRY_MS);
    const sub = AppState.addEventListener("change", (state) => state === "active" && void sync());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [pending, sync]);

  const value = useMemo(() => ({ items, syncing, lastSentAt, add, sync, remove }), [items, syncing, lastSentAt, add, sync, remove]);
  return <OutboxContext.Provider value={value}>{children}</OutboxContext.Provider>;
}

export function useOutbox() {
  const v = useContext(OutboxContext);
  if (!v) throw new Error("OutboxProvider is missing");
  return v;
}
