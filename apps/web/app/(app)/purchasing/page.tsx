"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, ClipboardList, PackageCheck, Plus, ScanBarcode, Send, Trash2, Truck, Wallet } from "lucide-react";
import { supplierSchema } from "@kassa/shared";
import { Badge, Button, cn, EmptyState, Field, formatMoney, formatNumber, Input, Modal, SearchInput, Segmented, Select, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { Pagination } from "@/lib/admin";
import { useStoreData } from "@/lib/catalog";
import type { Product } from "@/lib/mock";
import { parseTenge } from "@/lib/pos";
import { purchasingKey, STATUS_TONE, useAfterPurchasing, type MoneyAccount, type OrderDetail, type OrderRow, type SupplierDetail, type SupplierRow } from "@/lib/purchasing";
import { useSession } from "@/lib/session";
import { plural } from "@/lib/i18n";
import { usePurchMsg } from "@/lib/messages/purchasing";

const PAGE = 20;
/** Перевод, дата, текст ошибки и название статуса заказа — на языке интерфейса. */
function usePT() {
  const { t, locale, dateLocale } = usePurchMsg();
  return {
    t,
    locale,
    errText: (e: unknown) => (e instanceof ApiError ? e.message : t("error")),
    day: (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(dateLocale, { day: "numeric", month: "short", year: "numeric" }) : "—"),
    status: (s: OrderRow["status"]) => t(`st.${s}`),
  };
}
const qtyNum = (v: string) => {
  const s = v.replace(/\s/g, "").replace(",", ".");
  return s === "" || !/^\d+(\.\d{0,3})?$/.test(s) ? null : Number(s);
};
const tenge = (v: number) => (v ? String(v / 100) : "");

/** Долг: > 0 — мы должны, < 0 — аванс у поставщика. */
function Debt({ v }: { v: number }) {
  const { t } = usePT();
  if (!v) return <span className="num text-ink-3">0 ₸</span>;
  return v > 0 ? <span className="num text-bad">{formatMoney(v)}</span> : <span className="num text-ok">{t("advance", { x: formatMoney(-v) })}</span>;
}

export default function PurchasingPage() {
  const { can } = useSession();
  const { demo, products } = useStoreData();
  const { t } = usePT();
  const [tab, setTab] = useState<"orders" | "suppliers">("orders");
  const [editor, setEditor] = useState<{ order?: OrderDetail; prefill?: "low" } | null>(null);
  const [supplierForm, setSupplierForm] = useState<{ supplier?: SupplierDetail } | null>(null);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [openSupplier, setOpenSupplier] = useState<string | null>(null);
  const manage = can("purchasing.manage");

  if (!can("purchasing.view")) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} />
        <EmptyState icon={<Truck size={24} />} title={t("noAccess")}>
          {t("noAccessText")}
        </EmptyState>
      </div>
    );
  }
  if (demo) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} />
        <EmptyState icon={<Truck size={24} />} title={t("demoTitle")}>
          {t("demoText")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("title")}
        sub={t("sub")}
        actions={
          manage ? (
            <>
              <Button icon={<Building2 size={16} />} onClick={() => setSupplierForm({})}>
                {t("supplier")}
              </Button>
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEditor({})} disabled={!products.length}>
                {t("order")}
              </Button>
            </>
          ) : undefined
        }
      />
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "orders", label: t("tabOrders") },
          { value: "suppliers", label: t("tabSuppliers") },
        ]}
      />
      {tab === "orders" ? (
        <OrdersTab onOpen={setOpenOrder} onLow={manage ? () => setEditor({ prefill: "low" }) : undefined} lowCount={products.filter((p) => p.stock < p.min).length} />
      ) : (
        <SuppliersTab onOpen={setOpenSupplier} onCreate={manage ? () => setSupplierForm({}) : undefined} />
      )}

      {editor && (
        <OrderEditor
          order={editor.order}
          prefill={editor.prefill}
          products={products}
          onClose={() => setEditor(null)}
          onSaved={(id) => {
            setEditor(null);
            setOpenOrder(id);
          }}
          onNewSupplier={() => setSupplierForm({})}
        />
      )}
      {openOrder && <OrderModal id={openOrder} onClose={() => setOpenOrder(null)} onEdit={(o) => (setOpenOrder(null), setEditor({ order: o }))} onSupplier={(id) => (setOpenOrder(null), setOpenSupplier(id))} />}
      {openSupplier && <SupplierModal id={openSupplier} onClose={() => setOpenSupplier(null)} onEdit={(s) => setSupplierForm({ supplier: s })} onOrder={(id) => (setOpenSupplier(null), setOpenOrder(id))} />}
      {supplierForm && <SupplierForm supplier={supplierForm.supplier} onClose={() => setSupplierForm(null)} />}
    </div>
  );
}

// ───────────── Заказы ─────────────

function OrdersTab({ onOpen, onLow, lowCount }: { onOpen: (id: string) => void; onLow?: () => void; lowCount: number }) {
  const [status, setStatus] = useState<"OPEN" | "" | "RECEIVED" | "CANCELLED">("OPEN");
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const { t, locale, errText, day, status: statusName } = usePT();
  useEffect(() => {
    const timer = setTimeout(() => (setQ(query.trim()), setPage(1)), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE), ...(status ? { status } : {}), ...(q ? { q } : {}) });
  const list = useQuery({ queryKey: [...purchasingKey, "orders", params.toString()], queryFn: () => api<{ total: number; items: OrderRow[] }>(`/purchasing/orders?${params}`), placeholderData: keepPreviousData });
  const d = list.data;

  return (
    <div className="flex flex-col gap-4">
      {onLow && lowCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warn bg-warn-soft px-4 py-3">
          <span className="text-base text-ink">
            {t("lowLine", { n: formatNumber(lowCount), w: plural(locale, lowCount, ["товар", "товара", "товаров"], ["product", "products"], "") })}
          </span>
          <Button size="sm" onClick={onLow}>
            {t("orderLow")}
          </Button>
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Segmented
          value={status}
          onChange={(s) => (setStatus(s), setPage(1))}
          options={[
            { value: "OPEN", label: t("open") },
            { value: "RECEIVED", label: t("received") },
            { value: "CANCELLED", label: t("cancelled") },
            { value: "", label: t("all") },
          ]}
        />
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchOrders")} className="sm:max-w-xs" />
      </div>
      {list.error ? (
        <EmptyState title={t("ordersFailed")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
          {errText(list.error)}
        </EmptyState>
      ) : d && d.items.length === 0 ? (
        <EmptyState icon={<ClipboardList size={24} />} title={q ? t("notFound") : status === "OPEN" ? t("noOpen") : t("noOrders")}>
          {t("ordersText")}
        </EmptyState>
      ) : (
        <>
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>№</Th>
                  <Th>{t("supplier")}</Th>
                  <Th>{t("status")}</Th>
                  <Th className="hidden md:table-cell">{t("expected")}</Th>
                  <Th align="right">{t("sum")}</Th>
                  <Th align="right" className="hidden sm:table-cell">
                    {t("paid")}
                  </Th>
                </tr>
              </thead>
              <tbody>
                {(d?.items ?? []).map((o) => (
                  <Tr key={o.id} interactive onClick={() => onOpen(o.id)}>
                    <Td className="tnum font-medium">{o.number}</Td>
                    <Td className="max-w-0 min-w-40 truncate">{o.supplier.name}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[o.status]}>{statusName(o.status)}</Badge>
                      {o.status === "PARTIALLY_RECEIVED" && <span className="tnum ml-2 text-xs text-ink-3">{Math.round(o.progress * 100)} %</span>}
                    </Td>
                    <Td className="hidden text-ink-2 md:table-cell">{day(o.expectedAt)}</Td>
                    <Td num>{formatMoney(o.total)}</Td>
                    <Td num className={cn("hidden sm:table-cell", o.paidAmount >= o.total && o.total > 0 ? "text-ok" : "text-ink-2")}>
                      {formatMoney(o.paidAmount)}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          {d && d.total > PAGE && <Pagination page={page} pageSize={PAGE} total={d.total} onPage={setPage} />}
        </>
      )}
    </div>
  );
}

function OrderModal({ id, onClose, onEdit, onSupplier }: { id: string; onClose: () => void; onEdit: (o: OrderDetail) => void; onSupplier: (id: string) => void }) {
  const toast = useToast();
  const { can } = useSession();
  const after = useAfterPurchasing();
  const q = useQuery({ queryKey: [...purchasingKey, "order", id], queryFn: () => api<OrderDetail>(`/purchasing/orders/${id}`) });
  const [mode, setMode] = useState<"view" | "receive" | "pay">("view");
  const { t, errText, day, status } = usePT();
  const [busy, setBusy] = useState(false);
  const o = q.data;
  const manage = can("purchasing.manage");

  const act = async (action: "send" | "cancel" | "close", done: string) => {
    setBusy(true);
    try {
      await api(`/purchasing/orders/${id}/${action}`, { method: "POST" });
      toast({ tone: "ok", title: done });
      after();
    } catch (e) {
      toast({ tone: "bad", title: t("failed"), description: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  if (o && mode === "receive") return <ReceiveModal order={o} onBack={() => setMode("view")} onClose={onClose} />;
  if (o && mode === "pay") return <PayModal supplierId={o.supplier.id} supplierName={o.supplier.name} order={o} onClose={() => setMode("view")} />;

  const open = o && (o.status === "SENT" || o.status === "PARTIALLY_RECEIVED" || o.status === "DRAFT");
  const left = o ? o.total - o.paidAmount : 0;
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={o ? t("orderNo", { n: o.number }) : t("order")}
      description={o ? `${t("fromDate", { d: day(o.createdAt) })}${o.author ? ` · ${o.author}` : ""} · ${o.warehouse.name}` : undefined}
      footer={
        o && manage ? (
          <div className="flex w-full flex-wrap justify-end gap-2">
            {(o.status === "DRAFT" || o.status === "SENT") && o.receipts.length === 0 && (
              <Button variant="ghost" className="mr-auto text-bad" disabled={busy} onClick={() => void act("cancel", t("cancelledToast"))}>
                {t("cancelOrder")}
              </Button>
            )}
            {o.status === "PARTIALLY_RECEIVED" && (
              <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => void act("close", t("closedToast"))}>
                {t("closeRest")}
              </Button>
            )}
            {(o.status === "DRAFT" || o.status === "SENT") && o.receipts.length === 0 && <Button onClick={() => onEdit(o)}>{t("edit")}</Button>}
            {o.status !== "CANCELLED" && left > 0 && can("money.manage") && (
              <Button icon={<Wallet size={16} />} onClick={() => setMode("pay")}>
                {t("pay")}
              </Button>
            )}
            {o.status === "DRAFT" && (
              <Button icon={<Send size={16} />} disabled={busy} onClick={() => void act("send", t("sentToast"))}>
                {t("markSent")}
              </Button>
            )}
            {open && can("stock.document.manage") && (
              <Button variant="primary" icon={<PackageCheck size={16} />} onClick={() => setMode("receive")}>
                {t("receive")}
              </Button>
            )}
          </div>
        ) : (
          <Button onClick={onClose}>{t("close")}</Button>
        )
      }
    >
      {q.isLoading ? (
        <p className="py-8 text-center text-ink-3">{t("loading")}</p>
      ) : !o ? (
        <p className="text-bad">{errText(q.error)}</p>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => onSupplier(o.supplier.id)} className="text-md font-medium text-accent-ink hover:underline">
              {o.supplier.name}
            </button>
            <Badge tone={STATUS_TONE[o.status]}>{status(o.status)}</Badge>
          </div>
          {(o.expectedAt || o.comment || o.supplier.phone) && (
            <p className="text-base text-ink-2">
              {[o.expectedAt && t("expectedOn", { d: day(o.expectedAt) }), o.supplier.phone, o.comment].filter(Boolean).join(" · ")}
            </p>
          )}
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  <Th align="right">{t("ordered")}</Th>
                  <Th align="right">{t("receivedCol")}</Th>
                  <Th align="right">{t("price")}</Th>
                  <Th align="right">{t("sum")}</Th>
                </tr>
              </thead>
              <tbody>
                {o.items.map((i) => (
                  <Tr key={i.id}>
                    <Td className="max-w-0 min-w-44">
                      <span className="block truncate text-ink">{i.name}</span>
                      <span className="code block text-xs text-ink-3">{i.barcode || i.sku}</span>
                    </Td>
                    <Td num>
                      {formatNumber(i.quantity)} {i.unit}
                    </Td>
                    <Td num className={i.receivedQty >= i.quantity ? "text-ok" : i.receivedQty > 0 ? "text-warn" : "text-ink-3"}>
                      {formatNumber(i.receivedQty)}
                    </Td>
                    <Td num className="text-ink-2">{formatMoney(i.unitCost)}</Td>
                    <Td num>{formatMoney(i.total)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <dl className="grid grid-cols-3 border-y border-line py-3">
            {[
              [t("orderSum"), formatMoney(o.total)],
              [t("receivedFor"), formatMoney(o.receivedAmount)],
              [t("paid"), formatMoney(o.paidAmount)],
            ].map(([k, v], i) => (
              <div key={k} className={cn(i > 0 && "border-l border-line pl-4")}>
                <dt className="text-xs text-ink-3">{k}</dt>
                <dd className="num mt-1 text-md font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {o.receipts.length > 0 && (
            <p className="text-sm text-ink-2">
              {t("receipts", { list: o.receipts.map((r) => t("receiptLine", { n: r.number, d: day(r.at), x: formatMoney(r.total) })).join("; ") })}
            </p>
          )}
          <p className="text-sm text-ink-3">
            {t("debtNow")} <Debt v={o.supplier.balance} />
          </p>
        </div>
      )}
    </Modal>
  );
}

function ReceiveModal({ order, onBack, onClose }: { order: OrderDetail; onBack: () => void; onClose: () => void }) {
  const toast = useToast();
  const after = useAfterPurchasing();
  const lines = order.items.map((i) => ({ ...i, left: Math.max(Math.round((i.quantity - i.receivedQty) * 1000) / 1000, 0) })).filter((i) => i.left > 0);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((i) => [i.id, String(i.left)])));
  const [cost, setCost] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((i) => [i.id, tenge(i.unitCost)])));
  const { t, errText } = usePT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rows = lines.map((i) => ({ i, q: qtyNum(qty[i.id] ?? ""), c: parseTenge(cost[i.id] ?? "") }));
  const chosen = rows.filter((r) => r.q != null && r.q > 0);
  const total = chosen.reduce((s, r) => s + Math.round((r.c ?? r.i.unitCost) * r.q!), 0);

  const submit = async () => {
    setError(null);
    if (rows.some((r) => (qty[r.i.id] ?? "") !== "" && r.q == null)) return setError(t("badQty"));
    if (rows.some((r) => r.q != null && r.q > r.i.left)) return setError(t("overReceive"));
    if (!chosen.length) return setError(t("needReceived"));
    setBusy(true);
    try {
      await api(`/purchasing/orders/${order.id}/receive`, { body: { items: chosen.map((r) => ({ orderItemId: r.i.id, quantity: r.q!, unitCost: r.c ?? r.i.unitCost })) } });
      toast({ tone: "ok", title: t("receivedToast"), description: t("receivedDesc", { x: formatMoney(total) }) });
      after();
      onBack();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={t("receiveTitle", { n: order.number })}
      description={t("receiveDesc", { s: order.supplier.name })}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-2">
            {t("toStock")} <span className="num font-medium text-ink">{formatMoney(total)}</span>
          </span>
          <span className="flex gap-2">
            <Button onClick={onBack}>{t("back")}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void submit()}>
              {busy ? t("posting") : t("postReceive")}
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>{t("product")}</Th>
                <Th align="right">{t("waiting")}</Th>
                <Th align="right">{t("arrived")}</Th>
                <Th align="right">{t("priceT")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ i, q }) => (
                <Tr key={i.id}>
                  <Td className="max-w-0 min-w-44">
                    <span className="block truncate text-ink">{i.name}</span>
                    <span className="code block text-xs text-ink-3">{i.barcode || i.sku}</span>
                  </Td>
                  <Td num className="text-ink-2">
                    {formatNumber(i.left)} {i.unit}
                  </Td>
                  <Td align="right">
                    <Input numeric inputMode="decimal" aria-label={t("arrivedOf", { name: i.name })} className="ml-auto h-9 w-24 text-right" invalid={q != null && q > i.left} value={qty[i.id] ?? ""} onChange={(e) => setQty((s) => ({ ...s, [i.id]: e.target.value.replace(/[^\d.,]/g, "") }))} />
                  </Td>
                  <Td align="right">
                    <Input numeric inputMode="decimal" aria-label={t("priceOf", { name: i.name })} className="ml-auto h-9 w-28 text-right" value={cost[i.id] ?? ""} onChange={(e) => setCost((s) => ({ ...s, [i.id]: e.target.value.replace(/[^\d.,]/g, "") }))} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
        <p className="text-sm text-ink-3">{t("priceNote")}</p>
        {error && (
          <p role="alert" className="text-base text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function OrderEditor({ order, prefill, products, onClose, onSaved, onNewSupplier }: { order?: OrderDetail; prefill?: "low"; products: Product[]; onClose: () => void; onSaved: (id: string) => void; onNewSupplier: () => void }) {
  const toast = useToast();
  const after = useAfterPurchasing();
  const suppliers = useQuery({ queryKey: [...purchasingKey, "suppliers", ""], queryFn: () => api<SupplierRow[]>("/purchasing/suppliers") });
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [supplierId, setSupplierId] = useState(order?.supplier.id ?? "");
  const [expectedAt, setExpectedAt] = useState(order?.expectedAt ? order.expectedAt.slice(0, 10) : "");
  const [comment, setComment] = useState(order?.comment ?? "");
  const [lines, setLines] = useState<{ id: string; qty: string; cost: string }[]>(() => {
    if (order) return order.items.map((i) => ({ id: i.variantId, qty: String(i.quantity), cost: tenge(i.unitCost) }));
    if (prefill === "low") {
      // До двух минимумов: заказываем столько, чтобы остаток стал вдвое больше минимального.
      return products.filter((p) => p.stock < p.min).map((p) => ({ id: p.id, qty: String(Math.max(Math.ceil(p.min * 2 - Math.max(p.stock, 0)), 1)), cost: tenge(p.cost) }));
    }
    return [];
  });
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t, errText } = usePT();
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supplierId && suppliers.data?.length === 1) setSupplierId(suppliers.data[0]!.id);
  }, [suppliers.data, supplierId]);

  const found = useMemo(() => {
    const s = query.trim().toLowerCase();
    return s ? products.filter((p) => p.name.toLowerCase().includes(s) || p.sku.toLowerCase().includes(s) || p.barcode.includes(s)).slice(0, 8) : [];
  }, [query, products]);
  const add = (p: Product) => {
    setLines((ls) => (ls.some((l) => l.id === p.id) ? ls : [...ls, { id: p.id, qty: "1", cost: tenge(p.cost) }]));
    setQuery("");
    searchRef.current?.focus();
  };
  const setLine = (id: string, k: "qty" | "cost", v: string) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, [k]: v.replace(/[^\d.,\s]/g, "") } : l)));
  const rows = lines.map((l) => ({ l, p: byId.get(l.id), q: qtyNum(l.qty), c: parseTenge(l.cost) }));
  const total = rows.reduce((s, r) => s + Math.round((r.c ?? 0) * (r.q ?? 0)), 0);

  const submit = async () => {
    setError(null);
    if (!supplierId) return setError(t("needSupplier"));
    if (!rows.length) return setError(t("needProducts"));
    if (rows.some((r) => !r.p)) return setError(t("deletedInOrder"));
    if (rows.some((r) => r.q == null || r.q <= 0)) return setError(t("needQty"));
    if (rows.some((r) => r.l.cost !== "" && r.c == null)) return setError(t("badPrice"));
    setBusy(true);
    try {
      const body = { supplierId, expectedAt: expectedAt || null, comment: comment.trim() || null, items: rows.map((r) => ({ variantId: r.l.id, quantity: r.q!, unitCost: r.c ?? 0 })) };
      const res = order ? await api<OrderDetail>(`/purchasing/orders/${order.id}`, { method: "PUT", body }) : await api<OrderDetail>("/purchasing/orders", { body });
      toast({ tone: "ok", title: order ? t("orderSaved") : t("orderCreated", { n: res.number }), description: t("orderHint") });
      after();
      onSaved(res.id);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={order ? t("orderNo", { n: order.number }) : t("newOrder")}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-2">
            {t("linesCount", { n: rows.length })} · <span className="num font-medium text-ink">{formatMoney(total)}</span>
          </span>
          <span className="flex gap-2">
            <Button onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void submit()}>
              {busy ? t("saving") : order ? t("save") : t("createOrder")}
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Field label={t("supplier")}>
            <div className="flex gap-2">
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="flex-1">
                <option value="">{suppliers.isLoading ? t("loading") : t("pickSupplier")}</option>
                {(suppliers.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Button icon={<Plus size={16} />} onClick={onNewSupplier} aria-label={t("newSupplier")}>
                <span className="hidden sm:inline">{t("new")}</span>
              </Button>
            </div>
          </Field>
          <Field label={t("expected")} optional>
            <Input type="date" value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} />
          </Field>
        </div>
        <Field label={t("comment")} optional>
          <Input value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder={t("commentPh")} />
        </Field>
        <div className="relative">
          <SearchInput
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              const exact = products.find((p) => p.barcode === query.trim()) ?? (found.length === 1 ? found[0] : undefined);
              if (exact) add(exact);
            }}
            placeholder={t("addSearch")}
            trailing={<ScanBarcode size={18} className="text-ink-3" />}
          />
          {found.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto rounded-md border border-line-strong bg-surface shadow-pop">
              {found.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-sunken">
                    <span className="min-w-0 truncate text-ink">{p.name}</span>
                    <span className="num shrink-0 text-sm text-ink-3">
                      {t("haveMin", { s: formatNumber(p.stock), m: formatNumber(p.min) })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {rows.length === 0 ? (
          <EmptyState className="py-6" icon={<ScanBarcode size={24} />} title={t("noLines")}>
            {t("noLinesText")}
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <thead>
                <tr>
                  <Th>{t("product")}</Th>
                  <Th align="right">{t("stock")}</Th>
                  <Th align="right">{t("toOrder")}</Th>
                  <Th align="right">{t("priceT")}</Th>
                  <Th align="right">{t("sum")}</Th>
                  <Th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {rows.map(({ l, p, q, c }) => (
                  <Tr key={l.id}>
                    <Td className="max-w-0 min-w-44">
                      <span className="block truncate text-ink">{p?.name ?? t("deletedProduct")}</span>
                      {p && <span className="code block text-xs text-ink-3">{p.barcode || p.sku}</span>}
                    </Td>
                    <Td num className={p && p.stock < p.min ? "text-warn" : "text-ink-2"}>
                      {p ? `${formatNumber(p.stock)} ${p.unit}` : "—"}
                    </Td>
                    <Td align="right">
                      <Input numeric inputMode="decimal" aria-label={t("qtyOf", { name: p?.name ?? "" })} className="ml-auto h-9 w-24 text-right" invalid={l.qty !== "" && q == null} value={l.qty} onChange={(e) => setLine(l.id, "qty", e.target.value)} />
                    </Td>
                    <Td align="right">
                      <Input numeric inputMode="decimal" aria-label={t("priceOf", { name: p?.name ?? "" })} className="ml-auto h-9 w-28 text-right" value={l.cost} onChange={(e) => setLine(l.id, "cost", e.target.value)} placeholder="0" />
                    </Td>
                    <Td num>{formatMoney(Math.round((c ?? 0) * (q ?? 0)))}</Td>
                    <Td>
                      <button type="button" aria-label={t("remove")} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} className="flex size-9 items-center justify-center rounded-md text-ink-3 hover:bg-sunken hover:text-ink">
                        <Trash2 size={16} />
                      </button>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
        {error && (
          <p role="alert" className="text-base text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ───────────── Поставщики ─────────────

function SuppliersTab({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate?: () => void }) {
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const { t, errText } = usePT();
  useEffect(() => {
    const timer = setTimeout(() => setQ(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);
  const list = useQuery({ queryKey: [...purchasingKey, "suppliers", q], queryFn: () => api<SupplierRow[]>(`/purchasing/suppliers${q ? `?q=${encodeURIComponent(q)}` : ""}`), placeholderData: keepPreviousData });
  const rows = list.data ?? [];
  const debt = rows.reduce((s, r) => s + Math.max(r.balance, 0), 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("searchSuppliers")} className="w-full sm:max-w-xs" />
        {debt > 0 && (
          <span className="text-base text-ink-2">
            {t("totalDebt")} <span className="num font-medium text-bad">{formatMoney(debt)}</span>
          </span>
        )}
      </div>
      {list.error ? (
        <EmptyState title={t("suppliersFailed")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
          {errText(list.error)}
        </EmptyState>
      ) : list.data && rows.length === 0 ? (
        <EmptyState icon={<Building2 size={24} />} title={q ? t("notFound") : t("noSuppliers")} action={onCreate && !q ? <Button variant="primary" onClick={onCreate}>{t("addSupplier")}</Button> : undefined}>
          {t("suppliersText")}
        </EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <thead>
              <tr>
                <Th>{t("supplier")}</Th>
                <Th className="hidden md:table-cell">{t("bin")}</Th>
                <Th className="hidden sm:table-cell">{t("contact")}</Th>
                <Th align="right">{t("openOrders")}</Th>
                <Th align="right">{t("debt")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <Tr key={s.id} interactive onClick={() => onOpen(s.id)}>
                  <Td className="max-w-0 min-w-40 truncate font-medium">{s.name}</Td>
                  <Td className="code hidden text-ink-2 md:table-cell">{s.bin ?? "—"}</Td>
                  <Td className="hidden max-w-0 min-w-32 truncate text-ink-2 sm:table-cell">{[s.contactName, s.phone].filter(Boolean).join(", ") || "—"}</Td>
                  <Td num className="text-ink-2">{s.openOrders || "—"}</Td>
                  <Td num>
                    <Debt v={s.balance} />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

function SupplierModal({ id, onClose, onEdit, onOrder }: { id: string; onClose: () => void; onEdit: (s: SupplierDetail) => void; onOrder: (id: string) => void }) {
  const toast = useToast();
  const { can } = useSession();
  const after = useAfterPurchasing();
  const q = useQuery({ queryKey: [...purchasingKey, "supplier", id], queryFn: () => api<SupplierDetail>(`/purchasing/suppliers/${id}`) });
  const [paying, setPaying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { t, errText, day, status } = usePT();
  const s = q.data;
  const manage = can("purchasing.manage");

  if (s && paying) return <PayModal supplierId={s.id} supplierName={s.name} defaultAmount={Math.max(s.balance, 0)} onClose={() => setPaying(false)} />;

  const remove = async () => {
    try {
      await api(`/purchasing/suppliers/${id}`, { method: "DELETE" });
      toast({ tone: "ok", title: t("supplierDeleted") });
      after();
      onClose();
    } catch (e) {
      setConfirmDelete(false);
      toast({ tone: "bad", title: t("notDeleted"), description: errText(e) });
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      side
      title={s?.name ?? t("supplier")}
      description={s ? [s.bin && t("binX", { x: s.bin }), s.contactName, s.phone].filter(Boolean).join(" · ") || undefined : undefined}
      footer={
        s && manage ? (
          confirmDelete ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-base text-ink">{t("deleteSupplierQ")}</span>
              <span className="flex gap-2">
                <Button onClick={() => setConfirmDelete(false)}>{t("no")}</Button>
                <Button variant="danger" onClick={() => void remove()}>
                  {t("del")}
                </Button>
              </span>
            </div>
          ) : (
            <>
              <Button variant="ghost" className="mr-auto text-bad" icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>
                {t("del")}
              </Button>
              <Button onClick={() => onEdit(s)}>{t("edit")}</Button>
              {can("money.manage") && (
                <Button variant="primary" icon={<Wallet size={16} />} onClick={() => setPaying(true)}>
                  {t("pay")}
                </Button>
              )}
            </>
          )
        ) : (
          <Button onClick={onClose}>{t("close")}</Button>
        )
      }
    >
      {!s ? (
        <p className="py-8 text-center text-ink-3">{q.error ? errText(q.error) : t("loading")}</p>
      ) : (
        <div className="flex flex-col gap-6">
          <div className="border-y border-line py-4">
            <p className="text-xs text-ink-3">{s.balance >= 0 ? t("weOwe") : t("advanceAt")}</p>
            <p className={cn("num mt-1 text-xl font-semibold", s.balance > 0 ? "text-bad" : s.balance < 0 ? "text-ok" : "text-ink")}>{formatMoney(Math.abs(s.balance))}</p>
          </div>
          {(s.email || s.address || s.iban || s.note) && (
            <dl className="flex flex-col">
              {[
                [t("email"), s.email],
                [t("address"), s.address],
                ["IBAN", s.iban],
                [t("note"), s.note],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
                    <dt className="text-ink-2">{k}</dt>
                    <dd className={cn("text-right text-ink", k === "IBAN" && "code")}>{v}</dd>
                  </div>
                ))}
            </dl>
          )}
          <History title={t("orders")} empty={t("noOrdersYet")}>
            {s.orders.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0">
                <button type="button" className="text-accent-ink hover:underline" onClick={() => onOrder(o.id)}>
                  № {o.number} · {day(o.createdAt)}
                </button>
                <span className="flex items-center gap-2">
                  <Badge tone={STATUS_TONE[o.status]}>{status(o.status)}</Badge>
                  <span className="num text-ink">{formatMoney(o.total)}</span>
                </span>
              </li>
            ))}
          </History>
          <History title={t("receiptsGrow")} empty={t("noReceipts")}>
            {s.receipts.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0">
                <span className="text-ink-2">
                  № {r.number} · {day(r.at)}
                  {r.order && t("orderRef", { n: r.order })}
                </span>
                <span className="num text-ink">+{formatMoney(r.total)}</span>
              </li>
            ))}
          </History>
          <History title={t("paymentsShrink")} empty={t("noPayments")}>
            {s.payments.map((p) => (
              <li key={p.id} className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0">
                <span className="min-w-0 text-ink-2">
                  {day(p.at)} · {p.account}
                  {p.comment && <span className="block truncate text-xs text-ink-3">{p.comment}</span>}
                </span>
                <span className="num text-ok">−{formatMoney(p.amount)}</span>
              </li>
            ))}
          </History>
        </div>
      )}
    </Modal>
  );
}

function History({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold text-ink">{title}</h3>
      {children.length ? <ul className="flex flex-col">{children}</ul> : <p className="text-sm text-ink-3">{empty}</p>}
    </div>
  );
}

function PayModal({ supplierId, supplierName, order, defaultAmount, onClose }: { supplierId: string; supplierName: string; order?: OrderDetail; defaultAmount?: number; onClose: () => void }) {
  const toast = useToast();
  const after = useAfterPurchasing();
  const accounts = useQuery({ queryKey: [...purchasingKey, "accounts"], queryFn: () => api<MoneyAccount[]>("/purchasing/accounts") });
  const left = order ? order.total - order.paidAmount : (defaultAmount ?? 0);
  const [amount, setAmount] = useState(left > 0 ? String(left / 100) : "");
  const [accountId, setAccountId] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { t, errText } = usePT();

  useEffect(() => {
    if (!accountId && accounts.data?.length) setAccountId((accounts.data.find((a) => a.type === "BANK") ?? accounts.data[0]!).id);
  }, [accounts.data, accountId]);

  const tiyn = parseTenge(amount);
  const account = accounts.data?.find((a) => a.id === accountId);
  const submit = async () => {
    setError(null);
    if (!tiyn) return setError(t("needAmount"));
    if (!accountId) return setError(t("needAccount"));
    setBusy(true);
    try {
      await api(`/purchasing/suppliers/${supplierId}/payments`, { body: { amount: tiyn, accountId, orderId: order?.id, comment: comment.trim() || undefined } });
      toast({ tone: "ok", title: t("paidToast"), description: `${supplierName}: ${formatMoney(tiyn)}` });
      after();
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={order ? t("payOrder", { n: order.number }) : t("paySupplier")}
      description={supplierName}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void submit()}>
            {busy ? t("posting") : t("pay")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {order && (
          <p className="text-base text-ink-2">
            {t("payLeft", { t: formatMoney(order.total), p: formatMoney(order.paidAmount) })} <span className="num font-medium text-ink">{formatMoney(left)}</span>.
          </p>
        )}
        <Field label={t("amountT")} error={error ?? undefined}>
          <Input numeric inputMode="decimal" className="h-12 text-lg" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} autoFocus />
        </Field>
        <Field label={t("fromAccount")} hint={account ? t("accountBalance", { x: formatMoney(account.balance) }) : undefined}>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {(accounts.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("comment")} optional>
          <Input value={comment} maxLength={300} onChange={(e) => setComment(e.target.value)} placeholder={t("payPh")} />
        </Field>
        {account?.type === "CASH" && <p className="text-sm text-ink-3">{t("cashNote")}</p>}
        {!order && left <= 0 && <p className="text-sm text-ink-3">{t("noDebt")}</p>}
      </div>
    </Modal>
  );
}

function SupplierForm({ supplier, onClose }: { supplier?: SupplierDetail; onClose: () => void }) {
  const toast = useToast();
  const after = useAfterPurchasing();
  const keys = ["name", "bin", "contactName", "phone", "email", "address", "iban", "note"] as const;
  type K = (typeof keys)[number];
  const [form, setForm] = useState<Record<K, string>>(() => Object.fromEntries(keys.map((k) => [k, (supplier?.[k] as string | null) ?? ""])) as Record<K, string>);
  const [errors, setErrors] = useState<Partial<Record<K | "_", string>>>({});
  const [busy, setBusy] = useState(false);
  const { t } = usePT();
  const set = (k: K, v: string) => (setForm((f) => ({ ...f, [k]: v })), setErrors((e) => ({ ...e, [k]: undefined, _: undefined })));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = Object.fromEntries(keys.map((k) => [k, form[k].trim() || null])) as Record<K, string | null>;
    const parsed = supplierSchema.safeParse({ ...body, name: body.name ?? "" });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    setBusy(true);
    try {
      if (supplier) await api(`/purchasing/suppliers/${supplier.id}`, { method: "PATCH", body: parsed.data });
      else await api("/purchasing/suppliers", { body: parsed.data });
      toast({ tone: "ok", title: supplier ? t("supplierSaved") : t("supplierAdded"), description: parsed.data.name });
      after();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) setErrors({ ...(err.fields as Record<string, string>), _: Object.keys(err.fields).length ? undefined : err.message });
    } finally {
      setBusy(false);
    }
  };

  const field = (k: K, label: string, placeholder: string, optional = true, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <Field label={label} optional={optional} error={errors[k]}>
      <Input value={form[k]} invalid={!!errors[k]} onChange={(e) => set(k, e.target.value)} placeholder={placeholder} {...extra} />
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      side
      title={supplier ? t("editSupplier") : t("newSupplier")}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" type="submit" form="supplier-form" disabled={busy}>
            {busy ? t("saving") : supplier ? t("save") : t("add")}
          </Button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        {field("name", t("f_name"), t("f_namePh"), false, { autoFocus: true })}
        <div className="grid grid-cols-2 gap-3">
          {field("bin", t("f_bin"), "123456789012", true, { inputMode: "numeric", className: "code" })}
          {field("phone", t("f_phone"), "+7 701 000 00 00", true, { inputMode: "tel" })}
        </div>
        {field("contactName", t("f_contact"), t("f_contactPh"))}
        {field("email", t("email"), "zakaz@supplier.kz", true, { inputMode: "email" })}
        {field("address", t("address"), t("f_addressPh"))}
        {field("iban", "IBAN", "KZ00 0000 0000 0000 0000", true, { className: "code" })}
        {field("note", t("note"), t("f_notePh"))}
        {errors._ && <p className="text-base text-bad">{errors._}</p>}
      </form>
    </Modal>
  );
}
