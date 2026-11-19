"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCheck, PackageMinus, PackagePlus, ScanBarcode, Trash2 } from "lucide-react";
import { Badge, Button, cn, EmptyState, Field, formatMoney, formatNumber, Input, Modal, SearchInput, Select, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { Pagination } from "@/lib/admin";
import { productsKey } from "@/lib/catalog";
import type { Product } from "@/lib/mock";
import { dashboardKey, parseTenge } from "@/lib/pos";
import { useStockMsg } from "@/lib/messages/stock";

export type DocType = "RECEIPT" | "WRITE_OFF" | "INVENTORY";

interface DocRow {
  id: string;
  type: DocType;
  typeLabel: string;
  number: string;
  warehouse: string;
  supplier: string | null;
  reason: string | null;
  comment: string | null;
  positions: number;
  totalCost: number | null;
  postedAt: string;
  author: string | null;
}
interface DocDetail extends Omit<DocRow, "positions" | "warehouse"> {
  warehouse: { id: string; name: string };
  items: { variantId: string; name: string; sku: string; unit: string; quantity: number; unitCost: number | null; expectedQty: number | null; countedQty: number | null }[];
}

const ICON: Record<DocType, React.ReactNode> = { RECEIPT: <PackagePlus size={24} />, WRITE_OFF: <PackageMinus size={24} />, INVENTORY: <ClipboardCheck size={24} /> };

/** Тексты документа на языке интерфейса + дата и текст ошибки. */
function useDocText(type?: DocType) {
  const { t, dateLocale } = useStockMsg();
  const m = type ? { title: t(`${type}.title`), one: t(`${type}.one`), empty: t(`${type}.empty`), icon: ICON[type], create: t(`${type}.create`) } : null;
  return {
    t,
    m: m!,
    errText: (e: unknown) => (e instanceof ApiError ? e.message : t("error")),
    when: (iso: string) => new Date(iso).toLocaleString(dateLocale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }),
  };
}

export const stockDocsKey = ["stock", "documents"] as const;
const PAGE = 20;
const num = (v: string) => {
  const s = v.replace(/\s/g, "").replace(",", ".");
  return s === "" || !/^\d+(\.\d{0,3})?$/.test(s) ? null : Number(s);
};

/** Журнал документов одного типа + кнопка создания. */
export function StockDocs({ type, products, canCreate }: { type: DocType; products: Product[]; canCreate: boolean }) {
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useQuery({
    queryKey: [...stockDocsKey, type, page],
    queryFn: () => api<{ total: number; items: DocRow[] }>(`/stock/documents?type=${type}&page=${page}&limit=${PAGE}`),
    placeholderData: keepPreviousData,
  });
  const { t, m, errText, when } = useDocText(type);
  const d = list.data;

  return (
    <div className="flex flex-col gap-4">
      {canCreate && (d?.items.length ?? 0) > 0 && (
        <div className="flex justify-end">
          <Button variant="primary" icon={m.icon} onClick={() => setCreating(true)}>
            {m.create}
          </Button>
        </div>
      )}
      {list.error ? (
        <EmptyState title={t("docsFailed")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
          {errText(list.error)}
        </EmptyState>
      ) : d && d.items.length === 0 ? (
        <EmptyState
          icon={m.icon}
          title={t("noDocs", { t: m.title })}
          action={
            canCreate ? (
              <Button variant="primary" onClick={() => setCreating(true)} disabled={!products.length}>
                {m.create}
              </Button>
            ) : undefined
          }
        >
          {products.length ? m.empty : t("firstProducts")}
        </EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>№</Th>
                  <Th>{t("date")}</Th>
                  <Th>{type === "RECEIPT" ? t("supplier") : type === "WRITE_OFF" ? t("reason") : t("comment")}</Th>
                  <Th align="right">{t("positions")}</Th>
                  <Th className="hidden md:table-cell">{t("author")}</Th>
                  <Th align="right">{type === "INVENTORY" ? t("diff") : t("sum")}</Th>
                </tr>
              </thead>
              <tbody>
                {(d?.items ?? []).map((r) => (
                  <Tr key={r.id} interactive onClick={() => setOpenId(r.id)}>
                    <Td className="tnum font-medium">{r.number}</Td>
                    <Td className="tnum whitespace-nowrap text-ink-2">{when(r.postedAt)}</Td>
                    <Td className="max-w-0 min-w-40 truncate">{(type === "RECEIPT" ? r.supplier : type === "WRITE_OFF" ? r.reason : r.comment) ?? <span className="text-ink-3">—</span>}</Td>
                    <Td num>{r.positions}</Td>
                    <Td className="hidden max-w-0 min-w-32 truncate text-ink-2 md:table-cell">{r.author ?? "—"}</Td>
                    <Td num className={cn(type === "INVENTORY" && (r.totalCost ?? 0) < 0 && "text-bad", type === "INVENTORY" && (r.totalCost ?? 0) > 0 && "text-ok")}>
                      {r.totalCost == null ? "—" : (type === "INVENTORY" && r.totalCost > 0 ? "+" : "") + formatMoney(r.totalCost)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          {d && d.total > PAGE && <Pagination page={page} pageSize={PAGE} total={d.total} onPage={setPage} />}
        </>
      )}

      {openId && <DocModal id={openId} onClose={() => setOpenId(null)} />}
      {creating && (
        <DocEditor
          type={type}
          products={products}
          onClose={() => setCreating(false)}
          onDone={(id) => {
            setCreating(false);
            setOpenId(id);
          }}
        />
      )}
    </div>
  );
}

function DocModal({ id, onClose }: { id: string; onClose: () => void }) {
  const doc = useQuery({ queryKey: [...stockDocsKey, "one", id], queryFn: () => api<DocDetail>(`/stock/documents/${id}`) });
  const d = doc.data;
  const { t, errText, when } = useDocText();
  return (
    <Modal open onClose={onClose} size="lg" title={d ? `${t(`${d.type}.one`)} № ${d.number}` : t("document")} description={d ? `${when(d.postedAt)} · ${d.warehouse.name}${d.author ? ` · ${d.author}` : ""}` : undefined} footer={<Button onClick={onClose}>{t("close")}</Button>}>
      {doc.isLoading ? (
        <p className="py-8 text-center text-ink-3">{t("loading")}</p>
      ) : !d ? (
        <p className="text-bad">{errText(doc.error)}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {(d.supplier || d.reason || d.comment) && (
            <dl className="flex flex-col gap-1 text-base">
              {d.supplier && <Line k={t("supplier")} v={d.supplier} />}
              {d.reason && <Line k={t("reason")} v={d.reason} />}
              {d.comment && <Line k={t("comment")} v={d.comment} />}
            </dl>
          )}
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  {d.type === "INVENTORY" ? (
                    <>
                      <Th align="right">{t("was")}</Th>
                      <Th align="right">{t("counted")}</Th>
                      <Th align="right">{t("diff")}</Th>
                    </>
                  ) : (
                    <>
                      <Th align="right">{t("qty")}</Th>
                      <Th align="right">{t("cost")}</Th>
                      <Th align="right">{t("sum")}</Th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {d.items.map((i) => (
                  <Tr key={i.variantId}>
                    <Td className="max-w-0 min-w-48">
                      <span className="block truncate text-ink">{i.name}</span>
                      <span className="code block text-xs text-ink-3">{i.sku}</span>
                    </Td>
                    {d.type === "INVENTORY" ? (
                      <>
                        <Td num className="text-ink-2">{formatNumber(i.expectedQty ?? 0)}</Td>
                        <Td num>{formatNumber(i.countedQty ?? 0)}</Td>
                        <Td num className={i.quantity < 0 ? "text-bad" : i.quantity > 0 ? "text-ok" : "text-ink-3"}>
                          {i.quantity > 0 ? "+" : ""}
                          {formatNumber(i.quantity)} {i.unit}
                        </Td>
                      </>
                    ) : (
                      <>
                        <Td num>
                          {formatNumber(i.quantity)} {i.unit}
                        </Td>
                        <Td num className="text-ink-2">{i.unitCost == null ? "—" : formatMoney(i.unitCost)}</Td>
                        <Td num>{i.unitCost == null ? "—" : formatMoney(Math.round(i.unitCost * i.quantity))}</Td>
                      </>
                    )}
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          {d.totalCost != null && (
            <div className="flex items-baseline justify-between border-t border-line-strong pt-3">
              <span className="text-base font-medium text-ink">{d.type === "INVENTORY" ? (d.totalCost < 0 ? t("shortage") : d.totalCost > 0 ? t("surplus") : t("noDiff")) : t("totalCost")}</span>
              <span className={cn("num text-lg font-semibold", d.type === "INVENTORY" && d.totalCost < 0 && "text-bad")}>{formatMoney(Math.abs(d.totalCost))}</span>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-ink-2">{k}</dt>
      <dd className="text-right text-ink">{v}</dd>
    </div>
  );
}

type Draft = { qty: Record<string, string>; cost: Record<string, string>; order: string[]; supplier: string; reason: string; comment: string };
const emptyDraft = (): Draft => ({ qty: {}, cost: {}, order: [], supplier: "", reason: "", comment: "" });

/**
 * Форма документа. Товары добавляются поиском или сканером (код + Enter). На ревизии повторный скан того же товара прибавляет 1.
 * Черновик хранится в браузере: случайно закрытая вкладка не теряет посчитанное.
 */
function DocEditor({ type, products, onClose, onDone }: { type: DocType; products: Product[]; onClose: () => void; onDone: (id: string) => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const draftKey = `kassa:stock-draft:${type}`;
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      return raw ? { ...emptyDraft(), ...JSON.parse(raw) } : emptyDraft();
    } catch {
      return emptyDraft();
    }
  });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const categories = useMemo(() => [...new Set(products.map((p) => p.category))].sort(), [products]);
  const { t, m, errText } = useDocText(type);

  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      /* приватный режим — черновик не сохраняется */
    }
  }, [draft, draftKey]);

  const lines = draft.order.map((id) => byId.get(id)).filter((p): p is Product => !!p);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)).slice(0, 8);
  }, [query, products]);

  const add = (p: Product, bump = false) => {
    setDraft((d) => {
      const has = d.order.includes(p.id);
      const cur = num(d.qty[p.id] ?? "") ?? 0;
      return {
        ...d,
        order: has ? d.order : [p.id, ...d.order],
        qty: bump ? { ...d.qty, [p.id]: String(cur + 1) } : has ? d.qty : { ...d.qty, [p.id]: type === "INVENTORY" ? "" : "1" },
        cost: has || type !== "RECEIPT" ? d.cost : { ...d.cost, [p.id]: p.cost ? String(p.cost / 100) : "" },
      };
    });
    setQuery("");
    searchRef.current?.focus();
  };
  const remove = (id: string) => setDraft((d) => ({ ...d, order: d.order.filter((x) => x !== id) }));
  const set = (k: "qty" | "cost", id: string, v: string) => setDraft((d) => ({ ...d, [k]: { ...d[k], [id]: v.replace(/[^\d.,\s]/g, "") } }));
  const addCategory = () => {
    const list = products.filter((p) => category === "all" || p.category === category);
    setDraft((d) => {
      const order = [...d.order];
      const qty = { ...d.qty };
      for (const p of list) if (!order.includes(p.id)) (order.push(p.id), (qty[p.id] = ""));
      return { ...d, order, qty };
    });
  };

  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = query.trim();
    const exact = products.find((p) => p.barcode === q || p.sku.toLowerCase() === q.toLowerCase());
    const target = exact ?? (found.length === 1 ? found[0] : undefined);
    if (target) add(target, type === "INVENTORY" || draft.order.includes(target.id));
    else if (q) toast({ tone: "bad", title: t("notFound"), description: t("notFoundText", { q }) });
  };

  // Только строки с введённым количеством; на ревизии пустое поле = «не считали».
  const rows = lines.map((p) => ({ p, q: num(draft.qty[p.id] ?? ""), c: parseTenge(draft.cost[p.id] ?? "") }));
  const filled = rows.filter((r) => r.q != null && (type === "INVENTORY" || r.q > 0));
  const invalid = rows.some((r) => (draft.qty[r.p.id] ?? "") !== "" && r.q == null);
  const total = type === "RECEIPT" ? filled.reduce((s, r) => s + Math.round((r.c ?? 0) * (r.q ?? 0)), 0) : type === "WRITE_OFF" ? filled.reduce((s, r) => s + Math.round(r.p.cost * (r.q ?? 0)), 0) : filled.reduce((s, r) => s + Math.round(r.p.cost * ((r.q ?? 0) - r.p.stock)), 0);
  const changed = type === "INVENTORY" ? filled.filter((r) => r.q !== r.p.stock).length : 0;

  const submit = async () => {
    setError(null);
    if (invalid) return setError(t("badQty"));
    if (!filled.length) return setError(type === "INVENTORY" ? t("needCounted") : t("needLines"));
    if (type === "WRITE_OFF" && draft.reason.trim().length < 3) return setError(t("needReason"));
    if (type === "RECEIPT" && filled.some((r) => (draft.cost[r.p.id] ?? "") !== "" && r.c == null)) return setError(t("badCost"));
    setBusy(true);
    try {
      const doc =
        type === "RECEIPT"
          ? await api<{ id: string; number: string }>("/stock/receipts", { body: { supplier: draft.supplier.trim() || undefined, comment: draft.comment.trim() || undefined, items: filled.map((r) => ({ variantId: r.p.id, quantity: r.q!, unitCost: r.c ?? 0 })) } })
          : type === "WRITE_OFF"
            ? await api<{ id: string; number: string }>("/stock/write-offs", { body: { reason: draft.reason.trim(), items: filled.map((r) => ({ variantId: r.p.id, quantity: r.q! })) } })
            : await api<{ id: string; number: string }>("/stock/inventories", { body: { comment: draft.comment.trim() || undefined, items: filled.map((r) => ({ variantId: r.p.id, countedQty: r.q! })) } });
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* нет доступа к хранилищу */
      }
      void qc.invalidateQueries({ queryKey: productsKey });
      void qc.invalidateQueries({ queryKey: stockDocsKey });
      void qc.invalidateQueries({ queryKey: dashboardKey });
      toast({ tone: "ok", title: t(`${type}.done`, { n: doc.number }) });
      onDone(doc.id);
    } catch (e) {
      setError(errText(e));
      if (e instanceof ApiError && e.code === "product_not_found") void qc.invalidateQueries({ queryKey: productsKey });
    } finally {
      setBusy(false);
    }
  };

  const clear = () => setDraft(emptyDraft());

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={m.create}
      description={t(`desc.${type}`)}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-2">
            {filled.length ? (
              <>
                {t("linesCount", { n: formatNumber(filled.length) })}
                {type === "INVENTORY" ? t("withDiff", { n: changed }) : ""} ·{" "}
                <span className={cn("num font-medium text-ink", type === "INVENTORY" && total < 0 && "text-bad")}>
                  {type === "INVENTORY" ? (total < 0 ? t("shortageLow") : total > 0 ? t("surplusLow") : "") : ""}
                  {formatMoney(Math.abs(total))}
                </span>
              </>
            ) : (
              t("autosave")
            )}
          </span>
          <span className="flex gap-2">
            {draft.order.length > 0 && (
              <Button variant="ghost" onClick={clear}>
                {t("clear")}
              </Button>
            )}
            <Button variant="primary" disabled={busy} onClick={() => void submit()}>
              {busy ? t("posting") : type === "INVENTORY" ? t("postInventory") : t("post")}
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {type === "RECEIPT" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("supplier")} optional>
              <Input value={draft.supplier} maxLength={200} onChange={(e) => setDraft((d) => ({ ...d, supplier: e.target.value }))} placeholder={t("supplierPh")} />
            </Field>
            <Field label={t("comment")} optional>
              <Input value={draft.comment} maxLength={500} onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))} placeholder={t("commentPh")} />
            </Field>
          </div>
        )}
        {type === "WRITE_OFF" && (
          <Field label={t("reason")}>
            <Input value={draft.reason} maxLength={200} onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))} placeholder={t("reasonPh")} />
          </Field>
        )}
        {type === "INVENTORY" && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label={t("comment")} optional className="flex-1">
              <Input value={draft.comment} maxLength={500} onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))} placeholder={t("invCommentPh")} />
            </Field>
            <div className="flex gap-2">
              <Select aria-label={t("category")} value={category} onChange={(e) => setCategory(e.target.value)} className="w-44">
                <option value="all">{t("allProducts")}</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
              <Button onClick={addCategory}>{t("addToList")}</Button>
            </div>
          </div>
        )}

        <div className="relative">
          <SearchInput
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder={type === "INVENTORY" ? t("scanPlus") : t("search")}
            trailing={<ScanBarcode size={18} className="text-ink-3" />}
            autoFocus
          />
          {found.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md border border-line-strong bg-surface shadow-pop">
              {found.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-sunken">
                    <span className="min-w-0 truncate text-ink">{p.name}</span>
                    <span className="num shrink-0 text-sm text-ink-3">
                      {formatNumber(p.stock)} {p.unit}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length === 0 ? (
          <EmptyState className="py-6" icon={<ScanBarcode size={24} />} title={t("emptyList")}>
            {type === "INVENTORY" ? t("emptyInv") : t("emptyDoc")}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  {type === "INVENTORY" ? (
                    <>
                      <Th align="right">{t("inBooks")}</Th>
                      <Th align="right">{t("counted")}</Th>
                      <Th align="right">{t("diff")}</Th>
                    </>
                  ) : (
                    <>
                      <Th align="right">{type === "WRITE_OFF" ? t("have") : t("stock")}</Th>
                      <Th align="right">{t("qty")}</Th>
                      {type === "RECEIPT" && <Th align="right">{t("costT")}</Th>}
                    </>
                  )}
                  <Th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ p, q }) => {
                  const diff = q == null ? null : Math.round((q - p.stock) * 1000) / 1000;
                  const over = type === "WRITE_OFF" && q != null && q > p.stock;
                  return (
                    <Tr key={p.id}>
                      <Td className="max-w-0 min-w-44">
                        <span className="block truncate text-ink">{p.name}</span>
                        <span className="code block text-xs text-ink-3">{p.barcode || p.sku}</span>
                      </Td>
                      <Td num className="text-ink-2">
                        {formatNumber(p.stock)} {p.unit}
                      </Td>
                      <Td align="right">
                        <Input
                          numeric
                          inputMode="decimal"
                          aria-label={t("qtyOf", { name: p.name })}
                          className={cn("ml-auto h-9 w-24 text-right", over && "border-bad")}
                          value={draft.qty[p.id] ?? ""}
                          onChange={(e) => set("qty", p.id, e.target.value)}
                          placeholder={type === "INVENTORY" ? "—" : "0"}
                          invalid={(draft.qty[p.id] ?? "") !== "" && q == null}
                        />
                      </Td>
                      {type === "INVENTORY" && (
                        <Td num className={diff == null || diff === 0 ? "text-ink-3" : diff < 0 ? "text-bad" : "text-ok"}>
                          {diff == null ? "—" : `${diff > 0 ? "+" : ""}${formatNumber(diff)}`}
                        </Td>
                      )}
                      {type === "RECEIPT" && (
                        <Td align="right">
                          <Input numeric inputMode="decimal" aria-label={t("costOf", { name: p.name })} className="ml-auto h-9 w-28 text-right" value={draft.cost[p.id] ?? ""} onChange={(e) => set("cost", p.id, e.target.value)} placeholder="0" />
                        </Td>
                      )}
                      <Td>
                        <button type="button" aria-label={t("remove")} onClick={() => remove(p.id)} className="flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink">
                          <Trash2 size={16} />
                        </button>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
        {type === "WRITE_OFF" && rows.some((r) => r.q != null && r.q > r.p.stock) && <Badge tone="bad">{t("overWriteOff")}</Badge>}
        {error && <p className="text-base text-bad" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}
