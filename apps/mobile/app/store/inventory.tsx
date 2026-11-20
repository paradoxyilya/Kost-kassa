import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { stockInventorySchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useDraft, useResource } from "../../src/hooks";
import { validQty, type Product } from "../../src/core/cart";
import { ApiError } from "../../src/core/api-client";
import { Scanner } from "../../src/scanner";
import { Amount, Btn, Busy, Chips, Empty, ErrorText, Field, IconBtn, List, Notice, Numpad, Row, Screen, SectionLabel, Sheet, Txt, formatTyped, qty, useColors } from "../../src/ui";

interface InventoryDraft {
  warehouseId: string;
  /** Посчитанное количество по товару: строка как ввели («12,5»); пусто — товар добавлен, но не посчитан. */
  quantities: Record<string, string>;
  /** Отправили, но ответа нет — нельзя слать снова, пока человек не проверит журнал. */
  uncertain: boolean;
}
const num = (v: string) => Number(v.replace(",", "."));

export default function Inventory() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const can = s.can("stock.inventory.manage");
  const draft = useDraft<InventoryDraft>("inventory", { warehouseId: "", quantities: {}, uncertain: false });
  const d = draft.value;
  const wh = useResource<{ id: string; name: string; branch: { name: string } }[]>("/stock/warehouses", can),
    products = useResource<Product[]>("/products", can);
  const [scanner, setScanner] = useState(false),
    [search, setSearch] = useState(""),
    [editing, setEditing] = useState<string | null>(null),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState("");
  const lock = useRef(false);
  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const warehouseId = d.warehouseId || (wh.data?.length === 1 ? wh.data[0]!.id : "");
  const update = (next: InventoryDraft) => {
    if (!lock.current && !d.uncertain) draft.update(next);
  };
  const add = (id: string) => {
    setDone("");
    update({ ...d, warehouseId, quantities: { ...d.quantities, [id]: String((num(d.quantities[id] ?? "0") || 0) + 1).replace(".", ",") } });
  };
  const entries = Object.entries(d.quantities);
  const submit = async () => {
    if (lock.current || d.uncertain) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    let sent = false;
    try {
      const p = stockInventorySchema.safeParse({
        warehouseId,
        items: entries.filter(([, v]) => v.trim() !== "").map(([variantId, v]) => ({ variantId, countedQty: num(v) })),
      });
      if (!p.success) throw new Error(p.error.issues[0]!.message);
      await draft.save({ ...d, warehouseId, uncertain: true });
      sent = true;
      const doc = await s.client.request<{ number: string }>("/stock/inventories", { body: p.data });
      await draft.save({ warehouseId, quantities: {}, uncertain: false });
      setDone(doc.number);
      await products.reload();
    } catch (e) {
      setError(e);
      // Сервер точно отказал (или запрос не ушёл) — можно править и отправлять снова.
      if (!sent || (e instanceof ApiError && e.status >= 400 && e.status < 500)) await draft.save({ ...d, warehouseId, uncertain: false });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const back = <IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />;
  if (!can)
    return (
      <Screen title={m("inv.title")} left={back}>
        <Empty icon="lock-closed-outline" title={m("inv.noRight")} />
      </Screen>
    );
  if (!draft.ready)
    return (
      <Screen title={m("inv.title")} left={back}>
        <Busy />
        <ErrorText error={draft.error} />
      </Screen>
    );
  const q = search.trim().toLowerCase();
  const found = q ? (products.data ?? []).filter((p) => `${p.name} ${p.barcode} ${p.sku}`.toLowerCase().includes(q)).slice(0, 12) : [];
  const counted = entries.filter(([, v]) => v.trim() !== "").length;
  return (
    <Screen
      title={m("inv.title")}
      subtitle={entries.length ? m("inv.counted", { n: counted }) : undefined}
      left={back}
      right={<IconBtn icon="refresh" label={m("common.refresh")} onPress={() => void Promise.all([wh.reload(), products.reload()])} />}
      footer={
        d.uncertain ? undefined : (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn title={m("pos.scan")} icon="scan" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setScanner(true)} />
            <Btn title={m("inv.post")} icon="checkmark-done" style={{ flex: 1.4 }} busy={busy} disabled={!warehouseId || !counted} onPress={() => void submit()} />
          </View>
        )
      }
    >
      <ErrorText error={error || draft.error || wh.error || products.error} />
      {(wh.loading || products.loading) && !products.data && <Busy />}
      {!!done && <Notice tone="ok" icon="checkmark-circle">{m("inv.posted", { n: done })}</Notice>}
      {d.uncertain ? (
        <>
          <Notice tone="warn" icon="alert-circle">{m("inv.uncertain")}</Notice>
          <Btn title={m("inv.notPosted")} onPress={() => draft.update({ ...d, uncertain: false })} />
          <Btn title={m("inv.wasPosted")} kind="secondary" onPress={() => draft.update({ warehouseId: d.warehouseId, quantities: {}, uncertain: false })} />
        </>
      ) : (
        <>
          {(wh.data?.length ?? 0) > 1 && (
            <>
              <SectionLabel>{m("inv.warehouse")}</SectionLabel>
              <Chips scroll value={warehouseId} onChange={(id) => update({ ...d, warehouseId: id })} items={(wh.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.branch.name}` }))} />
            </>
          )}
          {wh.data?.length === 0 && <Notice tone="warn">{m("inv.noWarehouses")}</Notice>}
          <Field inCard={false} icon="search" placeholder={m("pos.searchShort")} value={search} onChangeText={setSearch} autoCorrect={false} />
          {!!found.length && (
            <List>
              {found.map((p) => (
                <Row
                  key={p.id}
                  icon="add-circle-outline"
                  iconTone="accent"
                  title={p.name}
                  subtitle={m("inv.accounted", { n: `${qty(p.stock)} ${p.unit}` })}
                  onPress={() => {
                    update({ ...d, warehouseId, quantities: { ...d.quantities, [p.id]: d.quantities[p.id] ?? "" } });
                    setSearch("");
                    setEditing(p.id);
                  }}
                />
              ))}
            </List>
          )}
          {!entries.length && !q ? (
            <Empty icon="barcode-outline" title={m("inv.empty")} text={m("inv.hint")} />
          ) : (
            !!entries.length && (
              <List>
                {[...entries].reverse().map(([id, v]) => {
                  const p = byId.get(id);
                  const diff = v.trim() !== "" && p ? num(v) - p.stock : 0;
                  return (
                    <Pressable key={id} accessibilityRole="button" onPress={() => setEditing(id)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, opacity: pressed ? 0.6 : 1 })}>
                      <View style={{ flex: 1 }}>
                        <Txt weight="600">{p?.name ?? id}</Txt>
                        <Txt muted size={14}>
                          {m("inv.accounted", { n: `${qty(p?.stock ?? 0)} ${p?.unit ?? ""}` })}
                          {diff ? ` · ${diff > 0 ? "+" : ""}${qty(diff)}` : ""}
                        </Txt>
                      </View>
                      <Txt size={20} weight="800" color={v.trim() === "" ? c.ink3 : diff ? c.warn : c.ok}>
                        {v.trim() === "" ? "—" : formatTyped(v)}
                      </Txt>
                    </Pressable>
                  );
                })}
              </List>
            )
          )}
        </>
      )}
      <CountSheet
        product={editing ? byId.get(editing) : undefined}
        value={editing ? (d.quantities[editing] ?? "") : ""}
        onClose={() => setEditing(null)}
        onSave={(v) => {
          if (editing) update({ ...d, warehouseId, quantities: { ...d.quantities, [editing]: v } });
          setEditing(null);
        }}
        onRemove={() => {
          if (editing) {
            const next = { ...d.quantities };
            delete next[editing];
            update({ ...d, quantities: next });
          }
          setEditing(null);
        }}
      />
      <Scanner
        open={scanner}
        onClose={() => setScanner(false)}
        onScan={(code) => {
          const p = products.data?.find((x) => x.barcode === code || x.sku === code);
          if (!p) return { ok: false, text: m("pos.unknownCode", { q: code }) };
          add(p.id);
          return { ok: true, text: `${p.name} · ${formatTyped(String((num(d.quantities[p.id] ?? "0") || 0) + 1))}` };
        }}
      />
    </Screen>
  );
}

function CountSheet({ product, value, onClose, onSave, onRemove }: { product?: Product; value: string; onClose: () => void; onSave: (v: string) => void; onRemove: () => void }) {
  const m = useMsg();
  const [text, setText] = useState<string | null>(null);
  const v = text ?? value;
  const ok = v === "" || v === "0" || validQty(num(v));
  const close = (fn: () => void) => {
    setText(null);
    fn();
  };
  return (
    <Sheet
      open={!!product}
      onClose={() => close(onClose)}
      title={product?.name}
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn title={m("pos.remove")} kind="danger" icon="trash-outline" style={{ flex: 1 }} onPress={() => close(onRemove)} />
          <Btn title={m("pos.save")} style={{ flex: 2 }} disabled={!ok} onPress={() => close(() => onSave(v))} />
        </View>
      }
    >
      <Amount caption={product ? m("inv.accounted", { n: `${qty(product.stock)} ${product.unit}` }) : undefined} value={v ? formatTyped(v) : "—"} size={44} />
      <Numpad value={v} onChange={setText} decimals={3} max={7} />
    </Sheet>
  );
}
