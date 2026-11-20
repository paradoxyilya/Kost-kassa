/**
 * Новый товар или правка карточки (?id=). Как форма товара на сайте: штрихкод сканером или руками,
 * поиск карточки в Национальном каталоге (НКТ), цены, категория, минимальный остаток, удаление.
 * Остаток при правке не меняется — для этого приход, списание или ревизия.
 */
import { useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { createProductSchema, gtinSchema, updateProductSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { ApiError } from "../../src/core/api-client";
import { Scanner } from "../../src/scanner";
import { ConfirmSheet, type Confirm } from "../../src/confirm";
import { NO_CATEGORY, UNITS, parseQty, parseTenge, tengeText, type CatalogItem, type StockProduct, useStockMsg } from "../../src/stock";
import { Btn, Busy, Chips, Empty, ErrorText, Field, FieldError, IconBtn, List, Notice, Screen, SectionLabel, Txt, qty } from "../../src/ui";

const EMPTY = { barcode: "", ntin: "", name: "", unit: "шт", category: "", price: "", purchasePrice: "", quantity: "", minStock: "" };
type Form = typeof EMPTY;
const fromProduct = (p: StockProduct): Form => ({
  barcode: p.barcode,
  ntin: p.ntin ?? "",
  name: p.name,
  unit: p.unit,
  category: p.category === NO_CATEGORY ? "" : p.category,
  price: tengeText(p.price),
  purchasePrice: p.cost ? tengeText(p.cost) : "",
  quantity: "",
  minStock: p.min ? String(p.min).replace(".", ",") : "",
});

/** Назад к складу; если экран открыт по ссылке без истории — на вкладку «Склад». */
const leave = () => (router.canGoBack() ? router.back() : router.replace("/stock"));

export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const s = useSession(),
    t = useStockMsg();
  const products = useResource<StockProduct[]>("/products", true, { cache: true });
  const product = id ? products.data?.find((p) => p.id === id) : undefined;
  const back = <IconBtn icon="chevron-back" label={s.t("common.back")} onPress={leave} />;
  const title = id ? t("editTitle") : t("newTitle");
  if (!s.can("catalog.product.manage"))
    return (
      <Screen title={title} left={back}>
        <Empty icon="lock-closed-outline" title={t("noRight")} />
      </Screen>
    );
  if (id && !product)
    return (
      <Screen title={title} left={back}>
        {products.loading || !products.data ? <Busy /> : <Empty icon="cube-outline" title={t("notFoundProduct")} />}
        <ErrorText error={products.error} />
      </Screen>
    );
  const categories = [...new Set((products.data ?? []).map((p) => p.category))].filter((c) => c !== NO_CATEGORY).sort();
  return <FormBody key={product?.id ?? "new"} product={product} categories={categories} back={back} title={title} />;
}

function FormBody({ product, categories, back, title }: { product?: StockProduct; categories: string[]; back: React.ReactNode; title: string }) {
  const s = useSession(),
    t = useStockMsg(),
    m = useMsg();
  const editing = !!product;
  const canPrice = !editing || s.can("catalog.price.manage");
  const [form, setForm] = useState<Form>(product ? fromProduct(product) : EMPTY),
    [errors, setErrors] = useState<Partial<Record<keyof Form | "_", string>>>({}),
    [found, setFound] = useState<CatalogItem[] | null>(null),
    [looking, setLooking] = useState(false),
    [busy, setBusy] = useState(false),
    [scanner, setScanner] = useState(false),
    [error, setError] = useState<unknown>(null),
    [info, setInfo] = useState(""),
    [confirm, setConfirm] = useState<Confirm | null>(null);
  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined, _: undefined }));
  };
  const pick = (item: CatalogItem) => {
    const unit = item.unit && UNITS.find((u) => item.unit!.toLowerCase().startsWith(u === "л" ? "лит" : u));
    setForm((f) => ({ ...f, name: item.name, ntin: item.ntin ?? "", barcode: f.barcode || item.gtin || "", unit: unit || f.unit }));
    setFound(null);
    setInfo(t("foundNkt", { n: item.name }));
  };
  const lookup = async (barcode = form.barcode) => {
    setInfo("");
    const byCode = gtinSchema.safeParse(barcode);
    if (!byCode.success && form.name.trim().length < 3) return setErrors({ barcode: t("needCode") });
    setLooking(true);
    setError(null);
    try {
      const items = byCode.success
        ? await s.client.request<CatalogItem[]>(`/catalog/barcode/${encodeURIComponent(byCode.data)}`)
        : await s.client.request<CatalogItem[]>(`/catalog/search?q=${encodeURIComponent(form.name.trim())}`);
      if (items.length === 1 && byCode.success) pick(items[0]!);
      else setFound(items);
    } catch (e) {
      setError(e);
    } finally {
      setLooking(false);
    }
  };
  const issues = (list: { path: PropertyKey[]; message: string }[]) => {
    const next: Record<string, string> = {};
    for (const i of list) next[String(i.path[0] ?? "_")] ??= i.message;
    setErrors(next);
  };
  const money = (k: "price" | "purchasePrice") => {
    const v = parseTenge(form[k]);
    if (Number.isNaN(v)) throw Object.assign(new Error(t("badMoney")), { field: k });
    return v;
  };
  const number = (k: "quantity" | "minStock") => {
    if (form[k].trim() === "") return undefined;
    const v = parseQty(form[k]);
    if (v === null) throw Object.assign(new Error(t("badQty")), { field: k });
    return v;
  };

  const save = async () => {
    setError(null);
    setErrors({});
    let body: Record<string, unknown>;
    try {
      if (editing) {
        const parsed = updateProductSchema.safeParse({
          name: form.name,
          barcode: form.barcode.trim() || null,
          ntin: form.ntin.trim() || null,
          unit: form.unit,
          category: form.category.trim() || null,
          ...(canPrice ? { price: money("price") } : {}),
          purchasePrice: money("purchasePrice") ?? 0,
          minStock: number("minStock") ?? null,
        });
        if (!parsed.success) return issues(parsed.error.issues);
        // Отправляем только изменённые поля — как на сайте.
        const was = fromProduct(product!);
        const old: Record<string, unknown> = { name: was.name, barcode: was.barcode || null, ntin: was.ntin || null, unit: was.unit, category: was.category || null, price: product!.price, purchasePrice: product!.cost ?? 0, minStock: product!.min || null };
        body = Object.fromEntries(Object.entries(parsed.data).filter(([k, v]) => v !== old[k] && !(k === "purchasePrice" && product!.cost === null && v === 0)));
        if (!Object.keys(body).length) return leave();
      } else {
        const parsed = createProductSchema.safeParse({
          name: form.name,
          barcode: form.barcode.trim() || undefined,
          ntin: form.ntin.trim() || undefined,
          unit: form.unit,
          category: form.category.trim() || undefined,
          price: money("price"),
          purchasePrice: money("purchasePrice"),
          quantity: number("quantity"),
          minStock: number("minStock"),
        });
        if (!parsed.success) return issues(parsed.error.issues);
        body = parsed.data;
      }
    } catch (e) {
      const field = (e as { field?: keyof Form }).field;
      return setErrors({ [field ?? "_"]: (e as Error).message });
    }
    setBusy(true);
    try {
      if (editing) await s.client.request(`/products/${product!.id}`, { method: "PATCH", body });
      else await s.client.request("/products", { body });
      leave();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields as Record<string, string>);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };

  const err = (k: keyof Form) => <FieldError text={errors[k]} />;
  return (
    <Screen
      title={title}
      subtitle={product?.name}
      left={back}
      footer={<Btn title={editing ? t("save") : t("add")} icon="checkmark" busy={busy} onPress={() => void save()} />}
    >
      <ErrorText error={error} />
      {!!info && <Notice tone="ok" icon="checkmark-circle">{info}</Notice>}

      <Field
        inCard={false}
        label={t("barcode")}
        icon="barcode-outline"
        placeholder="4870000000000"
        keyboardType="number-pad"
        value={form.barcode}
        onChangeText={(v) => set("barcode", v.replace(/\s/g, ""))}
        onSubmitEditing={() => void lookup()}
        right={<IconBtn icon="scan" size={40} tone="soft" label={m("pos.scan")} onPress={() => setScanner(true)} />}
      />
      {err("barcode")}
      <Txt faint size={13}>
        {t("barcodeHint")}
      </Txt>
      <Btn title={t("nkt")} icon="search" kind="secondary" busy={looking} onPress={() => void lookup()} />
      {found && (
        <>
          <SectionLabel>{found.length ? t("pickCard") : t("nothingNkt")}</SectionLabel>
          {!!found.length && (
            <List>
              {found.map((item) => (
                <Pressable key={`${item.ntin}-${item.name}`} accessibilityRole="button" onPress={() => pick(item)} style={({ pressed }) => ({ padding: 14, gap: 2, opacity: pressed ? 0.6 : 1 })}>
                  <Txt weight="600">{item.name}</Txt>
                  <Txt faint size={13}>
                    {item.gtin ? `GTIN ${item.gtin} · ` : ""}NTIN {item.ntin ?? "—"}
                  </Txt>
                </Pressable>
              ))}
            </List>
          )}
        </>
      )}

      <Field inCard={false} label={t("name")} placeholder={t("namePh")} value={form.name} onChangeText={(v) => set("name", v)} maxLength={200} />
      {err("name")}
      {!!form.ntin && (
        <Txt faint size={13}>
          {t("ntinNote", { n: form.ntin })}
        </Txt>
      )}

      <SectionLabel>{t("unit")}</SectionLabel>
      <Chips value={form.unit} onChange={(v) => set("unit", v)} items={(UNITS.includes(form.unit) ? UNITS : [form.unit, ...UNITS]).map((u) => ({ value: u, label: u }))} />

      <Field inCard={false} label={`${t("category")} · ${t("optional")}`} icon="pricetag-outline" placeholder={t("categoryPh")} value={form.category} onChangeText={(v) => set("category", v)} maxLength={80} />
      {categories.length > 0 && <Chips scroll value={form.category} onChange={(v) => set("category", v)} items={categories.map((x) => ({ value: x, label: x }))} />}

      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1, gap: 6 }}>
          <Field inCard={false} label={t("priceT")} keyboardType="decimal-pad" placeholder="0" value={form.price} editable={canPrice} onChangeText={(v) => set("price", v)} />
          {err("price")}
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Field inCard={false} label={editing ? t("purchaseT") : t("costT")} keyboardType="decimal-pad" placeholder="0" value={form.purchasePrice} onChangeText={(v) => set("purchasePrice", v)} />
          {err("purchasePrice")}
        </View>
      </View>
      {!canPrice && (
        <Txt faint size={13}>
          {t("noPriceRight")}
        </Txt>
      )}

      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1, gap: 6 }}>
          {editing ? (
            <Field inCard={false} label={t("stock")} value={`${qty(product!.stock)} ${product!.unit}`} editable={false} />
          ) : (
            <Field inCard={false} label={t("stockNow")} keyboardType="decimal-pad" placeholder="0" value={form.quantity} onChangeText={(v) => set("quantity", v)} />
          )}
          {err("quantity")}
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Field inCard={false} label={t("minStock")} keyboardType="decimal-pad" placeholder="0" value={form.minStock} onChangeText={(v) => set("minStock", v)} />
          {err("minStock")}
        </View>
      </View>
      <Txt faint size={13}>
        {editing ? t("stockHint") : t("minHint")}
      </Txt>
      {!!errors._ && <Notice tone="bad" icon="alert-circle">{errors._}</Notice>}

      {editing && (
        <Btn
          title={t("del")}
          kind="danger"
          icon="trash-outline"
          style={{ marginTop: 12 }}
          onPress={() =>
            setConfirm({
              text: t("confirmDel", { n: product!.name }),
              action: t("del"),
              run: async () => {
                await s.client.request(`/products/${product!.id}`, { method: "DELETE" });
                leave();
              },
            })
          }
        />
      )}
      <Scanner
        open={scanner}
        onClose={() => setScanner(false)}
        onScan={(code) => {
          set("barcode", code);
          setScanner(false);
          void lookup(code);
          return { ok: true, text: code };
        }}
      />
      <ConfirmSheet
        confirm={confirm}
        onClose={() => setConfirm(null)}
        onError={(e) => {
          setConfirm(null);
          setError(e);
        }}
      />
    </Screen>
  );
}
