"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import { createProductSchema, gtinSchema, updateProductSchema } from "@kassa/shared";
import { Button, cn, Field, Input, Modal, Select, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { productsKey, type CatalogItem } from "@/lib/catalog";
import type { Product } from "@/lib/mock";
import { useSession } from "@/lib/session";
import { useProductMsg } from "@/lib/messages/product";

const UNITS = ["шт", "кг", "л", "м", "упак", "усл"];
const EMPTY = { barcode: "", ntin: "", name: "", unit: "шт", category: "", price: "", purchasePrice: "", quantity: "", minStock: "" };
type Form = typeof EMPTY;

const tenge = (v: string) => (v.trim() === "" ? undefined : Math.round(Number(v.replace(/\s/g, "").replace(",", ".")) * 100));
const num = (v: string) => (v.trim() === "" ? undefined : Number(v.replace(",", ".")));

const fromProduct = (p: Product): Form => ({
  barcode: p.barcode,
  ntin: p.ntin ?? "",
  name: p.name,
  unit: p.unit,
  category: p.category === "Без категории" ? "" : p.category,
  price: String(p.price / 100),
  purchasePrice: p.cost ? String(p.cost / 100) : "",
  quantity: "",
  minStock: p.min ? String(p.min) : "",
});

/**
 * Новый товар или изменение карточки (product задан). По штрихкоду карточка подтягивается из Национального каталога (НКТ).
 * При изменении остаток не трогается — для этого приход, списание или ревизия.
 */
export function AddProductModal({ open, onClose, categories, product }: { open: boolean; onClose: () => void; categories: string[]; product?: Product | null }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useSession();
  const { t } = useProductMsg();
  const editing = !!product;
  const canPrice = !editing || can("catalog.price.manage");
  const [form, setForm] = useState<Form>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "_", string>>>({});
  const [found, setFound] = useState<CatalogItem[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(product ? fromProduct(product) : EMPTY);
      setErrors({});
      setFound(null);
      setConfirmDelete(false);
    }
  }, [open, product]);

  const set = (k: keyof Form, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined, _: undefined }));
  };

  const pick = (item: CatalogItem) => {
    const unit = item.unit && UNITS.find((u) => item.unit!.toLowerCase().startsWith(u === "шт" ? "шт" : u === "л" ? "лит" : u));
    setForm((f) => ({ ...f, name: item.name, ntin: item.ntin ?? "", barcode: f.barcode || item.gtin || "", unit: unit || f.unit }));
    setFound(null);
  };

  async function lookup() {
    const byCode = gtinSchema.safeParse(form.barcode);
    if (!byCode.success && form.name.trim().length < 3) {
      setErrors({ barcode: t("needCode") });
      return;
    }
    setLooking(true);
    try {
      const items = byCode.success
        ? await api<CatalogItem[]>(`/catalog/barcode/${encodeURIComponent(byCode.data)}`)
        : await api<CatalogItem[]>(`/catalog/search?q=${encodeURIComponent(form.name.trim())}`);
      if (items.length === 1 && byCode.success) {
        pick(items[0]!);
        toast({ tone: "ok", title: t("foundNkt"), description: items[0]!.name });
      } else setFound(items);
    } catch (e) {
      toast({ tone: "bad", title: t("notFound"), description: e instanceof ApiError ? e.message : undefined });
    } finally {
      setLooking(false);
    }
  }

  const onApiError = (e: unknown) => {
    if (e instanceof ApiError) setErrors({ ...(e.fields as Record<string, string>), _: Object.keys(e.fields).length ? undefined : e.message });
    else setErrors({ _: t("error") });
  };

  const create = useMutation({
    mutationFn: (body: unknown) => (editing ? api<{ changed: string[] }>(`/products/${product!.id}`, { method: "PATCH", body }) : api("/products", { body })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: productsKey });
      toast({ tone: "ok", title: editing ? t("saved") : t("added"), description: form.name });
      onClose();
    },
    onError: onApiError,
  });

  const remove = useMutation({
    mutationFn: () => api(`/products/${product!.id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: productsKey });
      toast({ tone: "ok", title: t("deleted"), description: product!.name });
      onClose();
    },
    onError: (e) => {
      setConfirmDelete(false);
      onApiError(e);
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) {
      // Отправляем только изменённые поля; пустое значение — очистить.
      const parsed = updateProductSchema.safeParse({
        name: form.name,
        barcode: form.barcode.trim() || null,
        ntin: form.ntin.trim() || null,
        unit: form.unit,
        category: form.category.trim() || null,
        ...(canPrice ? { price: tenge(form.price) } : {}),
        purchasePrice: tenge(form.purchasePrice) ?? 0,
        minStock: num(form.minStock) ?? null,
      });
      if (!parsed.success) {
        const next: Record<string, string> = {};
        for (const i of parsed.error.issues) next[String(i.path[0] ?? "_")] ??= i.message;
        return setErrors(next);
      }
      const was = fromProduct(product!);
      const diff = Object.fromEntries(
        Object.entries(parsed.data).filter(([k, v]) => {
          const old = { name: was.name, barcode: was.barcode || null, ntin: was.ntin || null, unit: was.unit, category: was.category || null, price: tenge(was.price), purchasePrice: tenge(was.purchasePrice) ?? 0, minStock: num(was.minStock) ?? null }[k];
          return v !== old;
        }),
      );
      if (!Object.keys(diff).length) return onClose();
      return create.mutate(diff);
    }
    const parsed = createProductSchema.safeParse({
      name: form.name,
      barcode: form.barcode.trim() || undefined,
      ntin: form.ntin.trim() || undefined,
      unit: form.unit,
      category: form.category.trim() || undefined,
      price: tenge(form.price),
      purchasePrice: tenge(form.purchasePrice),
      quantity: num(form.quantity),
      minStock: num(form.minStock),
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    create.mutate(parsed.data);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      side
      title={editing ? t("editTitle") : t("newTitle")}
      description={editing ? t("editDesc") : t("newDesc")}
      footer={
        confirmDelete ? (
          <div className="flex w-full flex-col gap-3">
            <p className="text-base text-ink">{t("confirmDel", { name: product!.name })}</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmDelete(false)}>{t("cancel")}</Button>
              <Button variant="danger" disabled={remove.isPending} onClick={() => remove.mutate()}>
                {remove.isPending ? t("deleting") : t("del")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {editing && (
              <Button variant="ghost" className="mr-auto text-bad" icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>
                {t("del")}
              </Button>
            )}
            <Button onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" type="submit" form="add-product" disabled={create.isPending}>
              {create.isPending ? t("saving") : editing ? t("save") : t("add")}
            </Button>
          </>
        )
      }
    >
      <form id="add-product" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("barcode")} error={errors.barcode} hint={t("barcodeHint")}>
          <div className="flex gap-2">
            <Input
              autoFocus
              inputMode="numeric"
              className="code"
              placeholder="4870000000000"
              value={form.barcode}
              invalid={!!errors.barcode}
              onChange={(e) => set("barcode", e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void lookup();
                }
              }}
            />
            <Button icon={<Search size={16} />} onClick={() => void lookup()} disabled={looking}>
              {looking ? t("searching") : t("nkt")}
            </Button>
          </div>
        </Field>

        {found && (
          <div className="rounded-md border border-line-strong">
            <p className="border-b border-line px-3 py-2 text-sm text-ink-3">{found.length ? t("pickCard") : t("nothingNkt")}</p>
            <ul className="max-h-56 overflow-y-auto">
              {found.map((item) => (
                <li key={`${item.ntin}-${item.name}`}>
                  <button type="button" onClick={() => pick(item)} className="w-full border-b border-line px-3 py-2 text-left last:border-0 hover:bg-sunken/60">
                    <span className="block text-base text-ink">{item.name}</span>
                    <span className="code block text-xs text-ink-3">
                      {item.gtin ? `GTIN ${item.gtin} · ` : ""}NTIN {item.ntin ?? "—"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <Field label={t("name")} error={errors.name}>
          <Input value={form.name} invalid={!!errors.name} onChange={(e) => set("name", e.target.value)} placeholder={t("namePh")} />
        </Field>
        {form.ntin && <p className="code -mt-2 text-xs text-ink-3">{t("ntinNote", { n: form.ntin })}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("unit")}>
            <Select value={form.unit} onChange={(e) => set("unit", e.target.value)}>
              {UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </Select>
          </Field>
          <Field label={t("category")} optional>
            <Input list="product-categories" value={form.category} onChange={(e) => set("category", e.target.value)} placeholder={t("categoryPh")} />
            <datalist id="product-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label={t("price")} error={errors.price} hint={canPrice ? undefined : t("noPriceRight")}>
            <Input numeric inputMode="decimal" value={form.price} invalid={!!errors.price} disabled={!canPrice} onChange={(e) => set("price", e.target.value)} placeholder="0" />
          </Field>
          <Field label={editing ? t("purchase") : t("cost")} error={errors.purchasePrice} optional>
            <Input numeric inputMode="decimal" value={form.purchasePrice} invalid={!!errors.purchasePrice} onChange={(e) => set("purchasePrice", e.target.value)} placeholder="0" />
          </Field>
          {editing ? (
            <Field label={t("stock")} hint={t("stockHint")}>
              <Input value={`${product!.stock} ${product!.unit}`} disabled />
            </Field>
          ) : (
            <Field label={t("stockNow")} error={errors.quantity} optional>
              <Input numeric inputMode="decimal" value={form.quantity} invalid={!!errors.quantity} onChange={(e) => set("quantity", e.target.value)} placeholder="0" />
            </Field>
          )}
          <Field label={t("minStock")} error={errors.minStock} optional>
            <Input numeric inputMode="decimal" value={form.minStock} invalid={!!errors.minStock} onChange={(e) => set("minStock", e.target.value)} placeholder="0" />
          </Field>
        </div>
        {errors._ && <p className={cn("text-base text-bad")}>{errors._}</p>}
      </form>
    </Modal>
  );
}
