/**
 * Новый приход, списание или перемещение (?type=RECEIPT|WRITE_OFF|TRANSFER) — как форма документа на сайте.
 * Товары добавляются поиском или сканером (повторный скан прибавляет 1). Черновик хранится на телефоне.
 */
import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Crypto from "expo-crypto";
import { stockReceiptSchema, stockTransferSchema, stockWriteOffSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useDraft, useResource } from "../../src/hooks";
import { Scanner } from "../../src/scanner";
import { parseQty, parseTenge, tengeText, type StockProduct, type Warehouse, useStockMsg } from "../../src/stock";
import { Btn, Busy, Chips, Empty, ErrorText, Field, IconBtn, Ionicons, List, Notice, Row, Screen, SectionLabel, Txt, money, qty, radius, useColors } from "../../src/ui";

type EditType = "RECEIPT" | "WRITE_OFF" | "TRANSFER";
interface Draft {
  order: string[];
  qty: Record<string, string>;
  cost: Record<string, string>;
  supplier: string;
  comment: string;
  reason: string;
  warehouseId: string;
  targetId: string;
  /** Ключ перемещения: повтор после обрыва связи не проведёт документ дважды. */
  transferId: string;
}
const EMPTY: Draft = { order: [], qty: {}, cost: {}, supplier: "", comment: "", reason: "", warehouseId: "", targetId: "", transferId: "" };

export default function Editor() {
  const params = useLocalSearchParams<{ type?: string }>();
  const type: EditType = params.type === "WRITE_OFF" || params.type === "TRANSFER" ? params.type : "RECEIPT";
  const s = useSession(),
    t = useStockMsg(),
    m = useMsg(),
    c = useColors();
  const can = s.can("stock.document.manage");
  const draft = useDraft<Draft>(`stock-${type}`, EMPTY);
  const d = draft.value;
  const products = useResource<StockProduct[]>("/products", can, { cache: true });
  const wh = useResource<Warehouse[]>("/stock/warehouses", can);
  const [search, setSearch] = useState(""),
    [scanner, setScanner] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [problem, setProblem] = useState(""),
    [done, setDone] = useState("");
  const lock = useRef(false);
  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const warehouses = wh.data ?? [];
  const source = d.warehouseId || (warehouses.length === 1 ? warehouses[0]!.id : "");
  const back = <IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />;
  const title = t(`${type}.create`);

  if (!can)
    return (
      <Screen title={title} left={back}>
        <Empty icon="lock-closed-outline" title={t("noRight")} />
      </Screen>
    );
  if (!draft.ready)
    return (
      <Screen title={title} left={back}>
        <Busy />
      </Screen>
    );

  const update = (next: Partial<Draft>) => {
    setProblem("");
    setDone("");
    draft.update({ ...d, ...next });
  };
  const add = (p: StockProduct, bump: boolean) => {
    const has = d.order.includes(p.id);
    const cur = parseQty(d.qty[p.id] ?? "") ?? 0;
    update({
      order: has ? d.order : [p.id, ...d.order],
      qty: { ...d.qty, [p.id]: bump && has ? String(Math.round((cur + 1) * 1000) / 1000).replace(".", ",") : has ? (d.qty[p.id] ?? "1") : "1" },
      cost: has || type !== "RECEIPT" ? d.cost : { ...d.cost, [p.id]: p.cost ? tengeText(p.cost) : "" },
    });
  };
  const remove = (id: string) => {
    const q = { ...d.qty };
    delete q[id];
    update({ order: d.order.filter((x) => x !== id), qty: q });
  };

  const lines = d.order.map((id) => byId.get(id)).filter((p): p is StockProduct => !!p);
  const rows = lines.map((p) => ({ p, q: parseQty(d.qty[p.id] ?? ""), c: parseTenge(d.cost[p.id] ?? "") }));
  const filled = rows.filter((r) => r.q != null && r.q > 0);
  const total = type === "RECEIPT" ? filled.reduce((sum, r) => sum + Math.round((Number.isNaN(r.c) ? 0 : (r.c ?? 0)) * r.q!), 0) : filled.reduce((sum, r) => sum + Math.round((r.p.cost ?? 0) * r.q!), 0);
  const q = search.trim().toLowerCase();
  const found = q ? (products.data ?? []).filter((p) => `${p.name} ${p.barcode} ${p.sku}`.toLowerCase().includes(q)).slice(0, 10) : [];

  const submit = async () => {
    if (lock.current) return;
    setError(null);
    if (rows.some((r) => (d.qty[r.p.id] ?? "") !== "" && r.q == null)) return setProblem(t("badQty"));
    if (!filled.length) return setProblem(t("needLines"));
    if (type === "WRITE_OFF" && d.reason.trim().length < 3) return setProblem(t("needReason"));
    if (type === "RECEIPT" && filled.some((r) => Number.isNaN(r.c))) return setProblem(t("badMoney"));
    if (type === "TRANSFER" && (!source || !d.targetId)) return setProblem(t("pickWh"));
    if (type === "TRANSFER" && source === d.targetId) return setProblem(t("sameWh"));
    const warehouseId = source || undefined;
    let path: string, body: unknown;
    if (type === "RECEIPT") {
      const p = stockReceiptSchema.safeParse({ warehouseId, supplier: d.supplier.trim() || undefined, comment: d.comment.trim() || undefined, items: filled.map((r) => ({ variantId: r.p.id, quantity: r.q!, unitCost: r.c ?? 0 })) });
      if (!p.success) return setProblem(p.error.issues[0]!.message);
      [path, body] = ["/stock/receipts", p.data];
    } else if (type === "WRITE_OFF") {
      const p = stockWriteOffSchema.safeParse({ warehouseId, reason: d.reason.trim(), items: filled.map((r) => ({ variantId: r.p.id, quantity: r.q! })) });
      if (!p.success) return setProblem(p.error.issues[0]!.message);
      [path, body] = ["/stock/write-offs", p.data];
    } else {
      const transferId = d.transferId || Crypto.randomUUID();
      if (!d.transferId) await draft.save({ ...d, transferId });
      const p = stockTransferSchema.safeParse({ id: transferId, warehouseId: source, targetWarehouseId: d.targetId, comment: d.comment.trim() || undefined, items: filled.map((r) => ({ variantId: r.p.id, quantity: r.q! })) });
      if (!p.success) return setProblem(p.error.issues[0]!.message);
      [path, body] = ["/stock/transfers", p.data];
    }
    lock.current = true;
    setBusy(true);
    try {
      const doc = await s.client.request<{ id: string; number: string }>(path, { body });
      await draft.save({ ...EMPTY, warehouseId: d.warehouseId, targetId: d.targetId });
      setSearch("");
      setProblem("");
      setDone(t(`${type}.done`, { n: doc.number }));
      void products.reload();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen
      title={title}
      subtitle={filled.length ? `${t("lines", { n: filled.length })} · ${money(total)}` : t(`${type}.hint`)}
      left={back}
      right={d.order.length ? <IconBtn icon="trash-outline" label={t("clear")} onPress={() => update({ ...EMPTY, warehouseId: d.warehouseId, targetId: d.targetId, transferId: d.transferId })} /> : undefined}
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn title={m("pos.scan")} icon="scan" kind="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => setScanner(true)} />
          <Btn title={t("post")} icon="checkmark-done" style={{ flex: 1.4 }} busy={busy} disabled={!filled.length} onPress={() => void submit()} />
        </View>
      }
    >
      {!!done && <Notice tone="ok" icon="checkmark-circle">{done}</Notice>}
      <ErrorText error={error || draft.error || products.error || wh.error} />
      {(products.loading || wh.loading) && !products.data && <Busy />}

      {type === "TRANSFER" ? (
        warehouses.length < 2 ? (
          wh.data && <Notice tone="warn">{t("needTwoWh")}</Notice>
        ) : (
          <>
            <SectionLabel>{t("from")}</SectionLabel>
            <Chips scroll value={source} onChange={(id) => update({ warehouseId: id })} items={warehouses.map((w) => ({ value: w.id, label: `${w.name} · ${w.branch.name}` }))} />
            <SectionLabel>{t("to")}</SectionLabel>
            <Chips scroll value={d.targetId} onChange={(id) => update({ targetId: id })} items={warehouses.filter((w) => w.id !== source).map((w) => ({ value: w.id, label: `${w.name} · ${w.branch.name}` }))} />
          </>
        )
      ) : (
        warehouses.length > 1 && (
          <>
            <SectionLabel>{t("warehouse")}</SectionLabel>
            <Chips scroll value={source} onChange={(id) => update({ warehouseId: id })} items={warehouses.map((w) => ({ value: w.id, label: `${w.name} · ${w.branch.name}` }))} />
          </>
        )
      )}

      {type === "RECEIPT" && <Field inCard={false} label={t("supplier")} icon="business-outline" placeholder={t("supplierPh")} value={d.supplier} maxLength={200} onChangeText={(v) => update({ supplier: v })} />}
      {type === "WRITE_OFF" && <Field inCard={false} label={t("reason")} icon="alert-circle-outline" placeholder={t("reasonPh")} value={d.reason} maxLength={200} onChangeText={(v) => update({ reason: v })} />}
      {type !== "WRITE_OFF" && <Field inCard={false} label={t("comment")} icon="chatbox-outline" placeholder={t("commentPh")} value={d.comment} maxLength={500} onChangeText={(v) => update({ comment: v })} />}

      <Field inCard={false} icon="search" placeholder={t("search")} value={search} onChangeText={setSearch} autoCorrect={false} />
      {!!found.length && (
        <List>
          {found.map((p) => (
            <Row
              key={p.id}
              icon="add-circle-outline"
              iconTone="accent"
              title={p.name}
              subtitle={t("have", { n: `${qty(p.stock)} ${p.unit}` })}
              onPress={() => {
                add(p, false);
                setSearch("");
              }}
            />
          ))}
        </List>
      )}

      {!lines.length && !q ? (
        <Empty icon="barcode-outline" title={t("addHint")} />
      ) : (
        !!lines.length && (
          <List>
            {rows.map(({ p, q: n }) => {
              const over = type !== "RECEIPT" && n != null && n > p.stock;
              return (
                <View key={p.id} style={{ padding: 14, gap: 10 }}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Txt weight="600">{p.name}</Txt>
                      <Txt muted size={13} color={over ? c.bad : undefined}>
                        {over ? `${t("over")} · ` : ""}
                        {t("have", { n: `${qty(p.stock)} ${p.unit}` })}
                      </Txt>
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={m("pos.remove")} hitSlop={8} onPress={() => remove(p.id)} style={{ padding: 4 }}>
                      <Ionicons name="close-circle" size={22} color={c.ink3} />
                    </Pressable>
                  </View>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <NumInput label={`${t("qty")}, ${p.unit}`} value={d.qty[p.id] ?? ""} bad={(d.qty[p.id] ?? "") !== "" && n == null} onChange={(v) => update({ qty: { ...d.qty, [p.id]: v } })} />
                    {type === "RECEIPT" && <NumInput label={t("costT")} value={d.cost[p.id] ?? ""} bad={Number.isNaN(parseTenge(d.cost[p.id] ?? ""))} onChange={(v) => update({ cost: { ...d.cost, [p.id]: v } })} />}
                  </View>
                </View>
              );
            })}
          </List>
        )
      )}
      {!!problem && <Notice tone="bad" icon="alert-circle">{problem}</Notice>}

      <Scanner
        open={scanner}
        onClose={() => setScanner(false)}
        onScan={(code) => {
          const p = products.data?.find((x) => x.barcode === code || x.sku === code);
          if (!p) return { ok: false, text: t("unknownCode", { q: code }) };
          add(p, true);
          const has = d.order.includes(p.id);
          return { ok: true, text: t("added1", { n: p.name, q: has ? qty((parseQty(d.qty[p.id] ?? "") ?? 0) + 1) : "1" }) };
        }}
      />
    </Screen>
  );
}

function NumInput({ label, value, bad, onChange }: { label: string; value: string; bad: boolean; onChange: (v: string) => void }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, gap: 4 }}>
      <Txt muted size={13} weight="600">
        {label}
      </Txt>
      <TextInput
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={(v) => onChange(v.replace(/[^\d.,\s]/g, ""))}
        placeholder="0"
        placeholderTextColor={c.ink3}
        style={{ minHeight: 46, borderRadius: radius.s, backgroundColor: c.sunken, paddingHorizontal: 12, fontSize: 17, fontWeight: "600", color: c.ink, borderWidth: bad ? 2 : 0, borderColor: c.bad }}
      />
    </View>
  );
}
