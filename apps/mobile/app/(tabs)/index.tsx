/**
 * Касса. Схема как у кассовых приложений банков: поиск и сканер сверху, плитки товаров,
 * внизу — «Оплатить N ₸». Оплата — в нижнем листе: позиции, покупатель, скидка, способ
 * оплаты плитками и цифровая клавиатура для наличных со сдачей.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, View, useWindowDimensions } from "react-native";
import * as Crypto from "expo-crypto";
import { createSaleSchema, maxBonusSpend, type CreateSaleInput } from "@kassa/shared";
import { ApiError } from "../../src/core/api-client";
import { isTransient } from "../../src/core/outbox";
import { useOutbox } from "../../src/outbox";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useDraft, useResource } from "../../src/hooks";
import { cartTotals, parseMoney, quickCash, scanProduct, validQty, type CartLine, type Product } from "../../src/core/cart";
import {
  Amount,
  Badge,
  Btn,
  Busy,
  Card,
  Chips,
  Empty,
  ErrorText,
  Field,
  IconBtn,
  Ionicons,
  Lines,
  List,
  Notice,
  Numpad,
  Row,
  Screen,
  Segments,
  Sheet,
  Stepper,
  Txt,
  formatTyped,
  money,
  qty,
  radius,
  useColors,
} from "../../src/ui";
import { Scanner } from "../../src/scanner";
import { OpenShift, ShiftSheet } from "../../src/shift-panel";
import { ReceiptActions, ReceiptPaper } from "../../src/receipt";
import type { Customer, Register, Sale } from "../../src/types";

interface CartDraft {
  lines: CartLine[];
  discountPct: number;
  customer: Customer | null;
  bonusSpend: number;
  registerId: string;
  /** Отправленный, но не подтверждённый сервером чек: повторяется с тем же id. */
  pending: CreateSaleInput | null;
}
const empty: CartDraft = { lines: [], discountPct: 0, customer: null, bonusSpend: 0, registerId: "", pending: null };
type Method = "CASH" | "CARD" | "KASPI_QR";
const ALL = "\u0000all";
const typedMoney = (v: string) => (v ? parseMoney(v.replace(",", ".")) : null);

export default function Pos() {
  const s = useSession();
  const m = useMsg();
  const c = useColors();
  const { width } = useWindowDimensions();
  const can = s.can("pos.sale.create");
  const draft = useDraft<CartDraft>("cart", empty);
  const d = draft.value;
  // Каталог и кассы запоминаются на телефоне: без интернета касса открывается и продаёт.
  const products = useResource<Product[]>("/products", can, { cache: true }),
    registers = useResource<Register[]>("/pos/registers", can, { cache: true });
  const outbox = useOutbox();
  const [offlineSale, setOfflineSale] = useState<{ total: number; change: number } | null>(null);
  const [queueSheet, setQueueSheet] = useState(false);
  const queued = outbox.items.filter((x) => !x.failed);
  const rejected = outbox.items.filter((x) => x.failed);
  const offline = products.offline || registers.offline;

  // Отложенные чеки дошли до сервера — обновляем остатки и номер смены.
  useEffect(() => {
    if (outbox.lastSentAt) void Promise.all([registers.reload(), products.reload()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outbox.lastSentAt]);
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState(ALL),
    [scanner, setScanner] = useState(false),
    [shiftSheet, setShiftSheet] = useState(false),
    [regSheet, setRegSheet] = useState(false),
    [checkout, setCheckout] = useState(false),
    [customerSheet, setCustomerSheet] = useState(false),
    [discountSheet, setDiscountSheet] = useState(false),
    [qtyFor, setQtyFor] = useState<string | null>(null),
    [received, setReceived] = useState(""),
    [method, setMethod] = useState<Method>("CASH"),
    [sale, setSale] = useState<Sale | null>(null),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const draftBody = useRef<CreateSaleInput | null>(null);
  const settings = useResource<{ bonusMaxSpendBp: number }>("/customers/bonus-settings", can && s.can("crm.customer.view"));

  const reg = registers.data?.find((r) => r.id === d.registerId) ?? registers.data?.[0];
  const catalog = products.data ?? [];
  const byId = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);
  const raw = cartTotals(d.lines, catalog, d.discountPct);
  const maxBonus = d.customer && settings.data ? maxBonusSpend(raw.total, d.customer.bonusBalance, settings.data.bonusMaxSpendBp) : 0;
  const bonus = Math.min(d.bonusSpend, maxBonus);
  const cash = method === "CASH" && received ? (typedMoney(received) ?? undefined) : undefined;
  const totals = cartTotals(d.lines, catalog, d.discountPct, bonus, cash);
  const count = d.lines.length;
  const maxDiscount = Math.max(s.can("pos.discount.manual") ? 100 : 20, Math.floor((d.customer?.discountBp ?? 0) / 100));

  const update = (next: Partial<CartDraft>) => {
    if (!d.pending && !lock.current) draft.update({ ...d, ...next });
  };
  const add = (id: string) => update({ lines: scanProduct(d.lines, id) });
  const setQty = (id: string, q: number) => update({ lines: q > 0 ? d.lines.map((l) => (l.variantId === id ? { ...l, quantity: q } : l)) : d.lines.filter((l) => l.variantId !== id) });

  const pay = async () => {
    if (lock.current || (!reg && !d.pending)) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      let body = d.pending;
      if (!body) {
        if (!reg?.shift) throw new Error(s.t("pos.shiftClosed"));
        if (d.lines.some((l) => !byId.has(l.variantId))) throw new Error(s.t("pos.notFound"));
        if (method === "CASH" && received && typedMoney(received) === null) throw new Error(s.t("shift.amountPositive"));
        if (method === "CASH" && totals.shortfall > 0) throw new Error(s.t("pos.notEnough", { x: money(totals.shortfall) }));
        body = createSaleSchema.parse({
          id: Crypto.randomUUID(),
          registerId: reg.id,
          items: d.lines,
          discountPct: d.discountPct,
          payments: [{ method, amount: Math.max(1, totals.due) }],
          cashReceived: method === "CASH" && received ? typedMoney(received) : undefined,
          customerId: d.customer?.id,
          bonusSpend: bonus,
          clientCreatedAt: new Date().toISOString(),
        });
        // Сначала сохраняем чек с его id: если ответ не придёт, повтор не создаст второй чек.
        await draft.save({ ...d, registerId: reg.id, pending: body });
      }
      draftBody.current = body;
      const result = await s.client.request<Sale>("/pos/sales", { body });
      setSale(result);
      setCheckout(false);
      await draft.save({ ...empty, registerId: body.registerId });
      setReceived("");
      setMethod("CASH");
      void Promise.all([registers.reload(), products.reload()]);
    } catch (e) {
      const body = draftBody.current;
      if (body && isTransient(e)) {
        // Нет связи (или сервер недоступен): чек уходит в очередь на телефоне и отправится сам,
        // когда появится интернет. id тот же — даже если сервер уже принял чек, второго не будет.
        await outbox.add(body, body.payments.reduce((sum, p) => sum + p.amount, 0));
        setOfflineSale({ total: body.payments.reduce((sum, p) => sum + p.amount, 0), change: body.cashReceived ? Math.max(0, body.cashReceived - body.payments[0]!.amount) : 0 });
        setCheckout(false);
        await draft.save({ ...empty, registerId: body.registerId });
        setReceived("");
        setMethod("CASH");
      } else {
        setError(e);
        // Сервер точно отказал — чек не создан, можно править корзину.
        if (e instanceof ApiError && [400, 403, 404, 409, 422].includes(e.status)) await draft.save({ ...d, pending: null });
      }
    } finally {
      draftBody.current = null;
      lock.current = false;
      setBusy(false);
    }
  };

  // ───────────── Особые состояния ─────────────
  if (!can)
    return (
      <Screen title={m("tab.pos")}>
        <Empty icon="lock-closed-outline" title={s.t("pos.noRegister")} text={s.t("pos.noRegisterText")} />
      </Screen>
    );
  if (!draft.ready || (registers.loading && !registers.data))
    return (
      <Screen title={m("tab.pos")}>
        <Busy text={s.t("pos.loading")} />
        <ErrorText error={draft.error} />
      </Screen>
    );
  if (sale)
    return (
      <Screen footer={<Btn title={s.t("pos.newReceipt")} big icon="add" onPress={() => setSale(null)} />}>
        <View style={{ alignItems: "center", gap: 8, paddingTop: 24 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: c.okSoft, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="checkmark" size={52} color={c.ok} />
          </View>
          <Txt size={20} weight="700">
            {m("pos.paidTitle")}
          </Txt>
          <Amount value={money(sale.total)} size={46} />
          <Txt muted>{m("pos.receiptNumber", { n: sale.number })}</Txt>
          {sale.change > 0 && <Badge tone="accent" text={m("pos.changeIs", { x: money(sale.change) })} />}
        </View>
        <ReceiptActions sale={sale} />
        <ReceiptPaper sale={sale} />
      </Screen>
    );

  if (offlineSale)
    return (
      <Screen footer={<Btn title={s.t("pos.newReceipt")} big icon="add" onPress={() => setOfflineSale(null)} />}>
        <View style={{ alignItems: "center", gap: 8, paddingTop: 24 }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: c.warnSoft, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="cloud-offline-outline" size={46} color={c.warn} />
          </View>
          <Txt size={20} weight="700" center>
            {m("pos.offlineTitle")}
          </Txt>
          <Amount value={money(offlineSale.total)} size={46} />
          {offlineSale.change > 0 && <Badge tone="accent" text={m("pos.changeIs", { x: money(offlineSale.change) })} />}
        </View>
        <Notice tone="warn" icon="information-circle">
          {m("pos.offlineText")}
        </Notice>
      </Screen>
    );

  const queueBanner =
    outbox.items.length > 0 ? (
      <Pressable accessibilityRole="button" onPress={() => setQueueSheet(true)}>
        <Notice tone={rejected.length ? "bad" : "warn"} icon={rejected.length ? "alert-circle-outline" : "cloud-upload-outline"}>
          {rejected.length ? m("pos.queueRejected", { n: rejected.length }) : m("pos.queue", { n: queued.length, x: money(queued.reduce((sum, x) => sum + x.total, 0)) })}
        </Notice>
      </Pressable>
    ) : offline ? (
      <Notice tone="warn" icon="cloud-offline-outline">
        {m("pos.offlineCatalog")}
      </Notice>
    ) : null;
  const queueList = (
    <Sheet
      open={queueSheet}
      onClose={() => setQueueSheet(false)}
      title={m("pos.queueTitle")}
      footer={queued.length ? <Btn title={m("pos.queueSend")} icon="cloud-upload-outline" busy={outbox.syncing} onPress={() => void outbox.sync()} /> : undefined}
    >
      <Txt muted size={14}>
        {m("pos.queueHint")}
      </Txt>
      <List>
        {outbox.items.map((x) => (
          <Row
            key={x.id}
            icon={x.failed ? "alert-circle-outline" : "time-outline"}
            iconTone={x.failed ? "bad" : "warn"}
            title={money(x.total)}
            subtitle={`${new Date(x.createdAt).toLocaleString(s.locale === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${x.failed ? (x.error ?? m("pos.queueFailed")) : m("pos.queueWaiting")}`}
            right={x.failed ? <IconBtn icon="trash-outline" label={m("pos.queueDelete")} size={40} onPress={() => void outbox.remove(x.id)} /> : undefined}
          />
        ))}
      </List>
    </Sheet>
  );

  const regLabel = reg ? `${reg.name}` : m("pos.chooseRegister");
  const shiftLabel = reg?.shift ? s.t("pos.shiftNo", { n: reg.shift.number }) : s.t("pos.shiftClosed");
  const header = {
    title: regLabel,
    subtitle: reg ? `${reg.branch.name} · ${shiftLabel}` : undefined,
    right: reg?.shift ? <IconBtn icon="time-outline" label={s.t("pos.shift")} onPress={() => setShiftSheet(true)} /> : undefined,
    left:
      (registers.data?.length ?? 0) > 1 && !d.pending ? (
        <IconBtn icon="swap-horizontal" label={m("pos.chooseRegister")} onPress={() => setRegSheet(true)} />
      ) : undefined,
  };
  const regPicker = (
    <Sheet open={regSheet} onClose={() => setRegSheet(false)} title={m("pos.chooseRegister")}>
      {d.lines.length > 0 && <Notice tone="warn">{s.t("pos.switchRegister")}</Notice>}
      <List>
        {(registers.data ?? []).map((r) => (
          <Row
            key={r.id}
            icon="calculator-outline"
            iconTone={r.id === reg?.id ? "accent" : "plain"}
            title={r.name}
            subtitle={`${r.branch.name} · ${r.shift ? s.t("pos.shiftNo", { n: r.shift.number }) : s.t("pos.shiftClosed")}`}
            onPress={() => {
              update({ registerId: r.id, lines: r.id === reg?.id ? d.lines : [] });
              setRegSheet(false);
            }}
          />
        ))}
      </List>
    </Sheet>
  );

  if (!reg)
    return (
      <Screen title={m("tab.pos")}>
        <ErrorText error={registers.error} />
        <Empty icon="calculator-outline" title={s.t("pos.noRegister")} text={s.t("pos.noRegisterText")} action={<Btn title={m("common.refresh")} kind="secondary" onPress={() => void registers.reload()} />} />
      </Screen>
    );
  if (!reg.shift && !d.pending)
    return (
      <Screen {...header}>
        <ErrorText error={registers.error} />
        <OpenShift register={reg} reload={registers.reload} />
        {regPicker}
      </Screen>
    );

  // ───────────── Каталог ─────────────
  const q = search.trim().toLowerCase();
  const categories = [...new Set(catalog.map((p) => p.category).filter((x): x is string => !!x))];
  const found = catalog.filter((p) => (category === ALL || p.category === category) && (!q || `${p.name} ${p.barcode} ${p.sku}`.toLowerCase().includes(q)));
  const inCart = new Map(d.lines.map((l) => [l.variantId, l.quantity]));
  const columns = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const onScan = (code: string) => {
    const p = catalog.find((x) => x.barcode === code || x.sku === code);
    if (!p) return { ok: false, text: m("pos.unknownCode", { q: code }) };
    add(p.id);
    return { ok: true, text: `${p.name} · ${money(p.price)}` };
  };

  return (
    <Screen
      {...header}
      scroll={false}
      padded={false}
      footer={
        d.pending ? (
          <Btn title={m("pos.retrySend")} big icon="refresh" busy={busy} onPress={() => setCheckout(true)} />
        ) : count ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setCheckout(true)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: 60, borderRadius: radius.m, backgroundColor: c.accent, paddingHorizontal: 18, gap: 12, opacity: pressed ? 0.8 : 1 })}
          >
            <View style={{ minWidth: 30, height: 30, borderRadius: 15, paddingHorizontal: 8, backgroundColor: "rgba(255,255,255,0.22)", alignItems: "center", justifyContent: "center" }}>
              <Txt color={c.onAccent} weight="800" size={15}>
                {count}
              </Txt>
            </View>
            <Txt color={c.onAccent} weight="700" size={18} style={{ flex: 1 }}>
              {s.t("pos.pay")}
            </Txt>
            <Txt color={c.onAccent} weight="800" size={20}>
              {money(totals.due)}
            </Txt>
          </Pressable>
        ) : (
          <Txt muted center size={14}>
            {s.t("pos.receiptEmptyText")}
          </Txt>
        )
      }
    >
      <View style={{ paddingHorizontal: 16, gap: 10, paddingBottom: 8 }}>
        {queueBanner}
        {queueList}
        <Field
          inCard={false}
          icon="search"
          placeholder={m("pos.searchShort")}
          value={search}
          onChangeText={setSearch}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => {
            // Ввод штрихкода с клавиатуры или внешнего сканера: точное совпадение — сразу в чек.
            const exact = catalog.find((p) => p.barcode === search.trim() || p.sku === search.trim());
            if (exact) {
              add(exact.id);
              setSearch("");
            }
          }}
          right={<IconBtn icon="scan" label={m("pos.scan")} tone="accent" size={40} onPress={() => setScanner(true)} />}
        />
        {categories.length > 1 && <Chips scroll value={category} onChange={setCategory} items={[{ value: ALL, label: s.t("pos.all") }, ...categories.map((x) => ({ value: x, label: x }))]} />}
        <ErrorText error={error || draft.error || (offline ? null : products.error || registers.error)} />
      </View>
      <FlatList
        key={columns}
        data={found}
        numColumns={columns}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }}
        refreshing={products.loading}
        onRefresh={() => void Promise.all([products.reload(), registers.reload()])}
        ListEmptyComponent={
          products.loading ? (
            <Busy text={s.t("pos.loading")} />
          ) : catalog.length ? (
            <Empty icon="search-outline" title={s.t("pos.notFound")} text={s.t("pos.notFoundText", { q: search })} />
          ) : (
            <Empty icon="cube-outline" title={s.t("pos.noProducts")} text={s.t("pos.noProductsText")} />
          )
        }
        renderItem={({ item: p }) => (
          <ProductTile
            product={p}
            quantity={inCart.get(p.id)}
            disabled={!!d.pending || busy}
            onPress={() => add(p.id)}
            onLongPress={() => {
              if (!inCart.has(p.id)) add(p.id);
              setQtyFor(p.id);
            }}
          />
        )}
      />

      {/* ───────────── Оплата ───────────── */}
      <Sheet
        open={checkout}
        onClose={() => setCheckout(false)}
        title={m("pos.cart")}
        full
        footer={
          <Btn
            title={busy ? s.t("pos.punching") : m("pos.punchFor", { x: money(d.pending ? d.pending.payments[0]!.amount : totals.due) })}
            big
            icon="checkmark-circle"
            busy={busy}
            disabled={!d.pending && (!count || !products.data || (method === "CASH" && totals.shortfall > 0))}
            onPress={() => void pay()}
          />
        }
      >
        <ErrorText error={error} />
        {d.pending && <Notice tone="warn" icon="cloud-offline-outline">{m("pos.pending")}</Notice>}
        <List>
          {d.lines.map((l) => {
            const p = byId.get(l.variantId);
            return (
              <View key={l.variantId} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12 }}>
                <Pressable style={{ flex: 1 }} onPress={() => !d.pending && setQtyFor(l.variantId)} accessibilityRole="button">
                  <Txt weight="600" numberOfLines={2}>
                    {p?.name ?? l.variantId}
                  </Txt>
                  <Txt muted size={14}>
                    {money(p?.price ?? 0)} × {qty(l.quantity)} {p?.unit} = {money(Math.round((p?.price ?? 0) * l.quantity))}
                  </Txt>
                </Pressable>
                <Stepper value={l.quantity} disabled={!!d.pending || busy} onChange={(n) => setQty(l.variantId, n)} />
              </View>
            );
          })}
        </List>
        {!d.pending && (
          <List>
            {s.can("crm.customer.view") && (
              <Row
                icon="person-outline"
                iconTone={d.customer ? "accent" : "plain"}
                title={d.customer ? d.customer.fullName : m("pos.addCustomer")}
                subtitle={d.customer ? s.t("pos.bonusBalance", { n: Math.floor(d.customer.bonusBalance / 100) }) : undefined}
                onPress={() => setCustomerSheet(true)}
              />
            )}
            {d.customer && maxBonus > 0 && (
              <Row
                icon="gift-outline"
                iconTone={bonus ? "accent" : "plain"}
                title={bonus ? s.t("pos.bonusSkip") : s.t("pos.bonusUse", { n: Math.floor(maxBonus / 100) })}
                subtitle={s.t("pos.bonusCan", { n: Math.floor(maxBonus / 100) })}
                onPress={() => update({ bonusSpend: bonus ? 0 : maxBonus })}
                chevron={false}
              />
            )}
            <Row icon="pricetag-outline" iconTone={d.discountPct ? "accent" : "plain"} title={m("pos.discountShort")} value={d.discountPct ? `${d.discountPct} %` : s.t("pos.none")} onPress={() => setDiscountSheet(true)} />
          </List>
        )}
        <Card>
          <Lines
            items={[
              (raw.discount > 0 || bonus > 0) && [s.t("pos.subtotal"), money(raw.subtotal)],
              raw.discount > 0 && [s.t("pos.discountPct", { p: d.discountPct }), "−" + money(raw.discount)],
              bonus > 0 && [m("rc.bonus"), "−" + money(bonus)],
              [s.t("pos.due"), money(totals.due), "bold"],
            ]}
          />
        </Card>
        {!d.pending && (
          <>
            <Segments
              value={method}
              onChange={(v) => {
                setMethod(v);
                setReceived("");
              }}
              items={[
                { value: "CASH", label: s.t("pos.cash"), icon: "cash-outline" },
                { value: "CARD", label: s.t("pos.card"), icon: "card-outline" },
                { value: "KASPI_QR", label: s.t("pos.kaspi"), icon: "qr-code-outline" },
              ]}
            />
            {method === "CASH" ? (
              <>
                <Amount caption={m("pos.receivedCash")} value={received ? formatTyped(received) + " ₸" : money(totals.due)} size={38} color={received ? undefined : c.ink3} />
                {received && totals.shortfall > 0 ? (
                  <Notice tone="bad" icon="alert-circle">{m("pos.shortIs", { x: money(totals.shortfall) })}</Notice>
                ) : (
                  <Notice tone="ok" icon="cash-outline">{received && totals.change > 0 ? m("pos.changeIs", { x: money(totals.change) }) : m("pos.noChange")}</Notice>
                )}
                <Chips
                  value={received}
                  onChange={setReceived}
                  items={quickCash(totals.due).map((v) => ({ value: String(v / 100).replace(".", ","), label: money(v) }))}
                />
                <Numpad value={received} onChange={setReceived} />
              </>
            ) : (
              <Notice icon={method === "CARD" ? "card-outline" : "qr-code-outline"}>{m(method === "CARD" ? "pos.confirmCard" : "pos.confirmKaspi", { x: money(totals.due) })}</Notice>
            )}
            <Btn
              title={m("pos.clearConfirm")}
              kind="ghost"
              icon="trash-outline"
              onPress={() => {
                update({ lines: [], customer: null, bonusSpend: 0, discountPct: 0 });
                setCheckout(false);
              }}
            />
          </>
        )}
      </Sheet>

      <QtySheet
        product={qtyFor ? byId.get(qtyFor) : undefined}
        value={qtyFor ? (inCart.get(qtyFor) ?? 1) : 1}
        onClose={() => setQtyFor(null)}
        onSave={(n) => {
          if (qtyFor) setQty(qtyFor, n);
          setQtyFor(null);
        }}
      />
      <DiscountSheet
        open={discountSheet}
        value={d.discountPct}
        max={maxDiscount}
        onClose={() => setDiscountSheet(false)}
        onSave={(p) => {
          update({ discountPct: p });
          setDiscountSheet(false);
        }}
      />
      <CustomerSheet
        open={customerSheet}
        current={d.customer}
        onClose={() => setCustomerSheet(false)}
        onPick={(cu) => {
          update({ customer: cu, bonusSpend: 0, discountPct: cu ? Math.max(d.discountPct, Math.floor(cu.discountBp / 100)) : d.discountPct });
          setCustomerSheet(false);
        }}
      />
      {reg.shift && <ShiftSheet open={shiftSheet} onClose={() => setShiftSheet(false)} register={reg} reload={registers.reload} />}
      {regPicker}
      <Scanner open={scanner} onClose={() => setScanner(false)} onScan={onScan} />
    </Screen>
  );
}

function ProductTile({ product: p, quantity, disabled, onPress, onLongPress }: { product: Product; quantity?: number; disabled: boolean; onPress: () => void; onLongPress: () => void }) {
  const c = useColors();
  const m = useMsg();
  const s = useSession();
  const selected = quantity !== undefined;
  return (
    <View style={{ flex: 1, padding: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${p.name}, ${money(p.price)}${selected ? `, ${qty(quantity!)}` : ""}`}
        disabled={disabled}
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => ({
          minHeight: 112,
          padding: 12,
          borderRadius: radius.l,
          backgroundColor: selected ? c.accentSoft : c.surface,
          borderWidth: 2,
          borderColor: selected ? c.accent : "transparent",
          justifyContent: "space-between",
          gap: 8,
          opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
          transform: [{ scale: pressed ? 0.98 : 1 }],
        })}
      >
        <Txt weight="600" size={15} numberOfLines={3}>
          {p.name}
        </Txt>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 6 }}>
          <View>
            <Txt weight="800" size={17}>
              {money(p.price)}
            </Txt>
            <Txt size={12} color={p.stock <= 0 ? c.bad : c.ink3}>
              {p.stock <= 0 ? s.t("pos.noStock") : m("pos.inStock", { n: `${qty(p.stock)} ${p.unit}` })}
            </Txt>
          </View>
          {selected && (
            <View style={{ minWidth: 30, height: 30, paddingHorizontal: 8, borderRadius: 15, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
              <Txt color={c.onAccent} weight="800" size={14}>
                {qty(quantity!)}
              </Txt>
            </View>
          )}
        </View>
      </Pressable>
    </View>
  );
}

/** Ввод количества с клавиатуры (весовые товары — до 3 знаков). */
function QtySheet({ product, value, onClose, onSave }: { product?: Product; value: number; onClose: () => void; onSave: (n: number) => void }) {
  const m = useMsg();
  const [text, setText] = useState("");
  const n = Number(text.replace(",", "."));
  const ok = !text || validQty(n);
  return (
    <Sheet
      open={!!product}
      onClose={() => {
        setText("");
        onClose();
      }}
      title={product?.name}
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn
            title={m("pos.remove")}
            kind="danger"
            icon="trash-outline"
            style={{ flex: 1 }}
            onPress={() => {
              setText("");
              onSave(0);
            }}
          />
          <Btn
            title={m("pos.save")}
            style={{ flex: 2 }}
            disabled={!ok}
            onPress={() => {
              onSave(text ? n : value);
              setText("");
            }}
          />
        </View>
      }
    >
      <Amount caption={`${m("pos.qtyTitle")}${product ? ", " + product.unit : ""}`} value={text ? formatTyped(text) : qty(value)} size={44} />
      {product && <Txt muted center>{money(Math.round(product.price * (text && ok ? n : value)))}</Txt>}
      <Numpad value={text} onChange={setText} decimals={3} max={7} />
    </Sheet>
  );
}

function DiscountSheet({ open, value, max, onClose, onSave }: { open: boolean; value: number; max: number; onClose: () => void; onSave: (p: number) => void }) {
  const s = useSession();
  const m = useMsg();
  const [text, setText] = useState("");
  const n = text ? Number(text) : value;
  const ok = Number.isInteger(n) && n >= 0 && n <= max;
  const presets = [0, 5, 10, 15, 20].filter((p) => p <= max);
  return (
    <Sheet open={open} onClose={() => { setText(""); onClose(); }} title={s.t("pos.discountTitle")} footer={<Btn title={m("pos.save")} disabled={!ok} onPress={() => { onSave(n); setText(""); }} />}>
      <Amount value={`${n} %`} caption={m("pos.discountUpTo", { n: max })} size={44} />
      <Chips value={text ? "" : String(value)} onChange={(v) => setText(v)} items={presets.map((p) => ({ value: String(p), label: p ? `${p} %` : s.t("pos.none") }))} />
      <Numpad value={text} onChange={setText} decimals={0} max={3} />
      {max < 100 && <Txt faint size={13}>{s.t("pos.discountNote")}</Txt>}
    </Sheet>
  );
}

function CustomerSheet({ open, current, onClose, onPick }: { open: boolean; current: Customer | null; onClose: () => void; onPick: (c: Customer | null) => void }) {
  const s = useSession();
  const [q, setQ] = useState("");
  const enabled = open && q.trim().length > 1;
  const list = useResource<{ items: (Customer & { phone?: string | null })[] }>(`/customers?q=${encodeURIComponent(q.trim())}&limit=20`, enabled);
  return (
    <Sheet open={open} onClose={onClose} title={s.t("pos.customer")} full>
      <Field inCard={false} icon="search" placeholder={s.t("pos.customerSearch")} value={q} onChangeText={setQ} autoFocus autoCorrect={false} />
      {current && <Btn title={s.t("pos.removeCustomer")} kind="danger" icon="close-circle-outline" onPress={() => onPick(null)} />}
      <ErrorText error={list.error} />
      {list.loading && <Busy />}
      {enabled && list.data && !list.data.items.length && <Txt muted center>{s.t("pos.nobody")}</Txt>}
      {!!list.data?.items.length && (
        <List>
          {list.data.items.map((cu) => (
            <Row
              key={cu.id}
              icon="person-outline"
              iconTone={cu.id === current?.id ? "accent" : "plain"}
              title={cu.fullName}
              subtitle={[cu.phone || s.t("pos.noPhone"), s.t("pos.bonusShort", { n: Math.floor(cu.bonusBalance / 100) }), cu.discountBp ? s.t("pos.personalDiscount", { p: cu.discountBp / 100 }) : ""].filter(Boolean).join(" · ")}
              onPress={() => {
                setQ("");
                onPick(cu);
              }}
            />
          ))}
        </List>
      )}
    </Sheet>
  );
}
