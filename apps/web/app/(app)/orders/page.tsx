"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Plus, Trash2, Wrench } from "lucide-react";
import { serviceOrderSchema } from "@kassa/shared";
import { Badge, Button, cn, EmptyState, Field, formatMoney, IconButton, Input, Modal, Select, Skeleton, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { ReceiptActions } from "@/components/receipt-actions";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { parseTenge, useMethodLabel } from "@/lib/pos";
import { useAccMsg } from "@/lib/messages/accounting";

type Order = { id: string; number: string; status: Status; itemName: string; problem: string | null; total: number; prepaidAmount: number; createdAt?: string; customer: { fullName: string }; items: { id: string; name: string; quantity: number; total: number }[]; events: { id: string; toStatus: Status; createdAt: string }[]; sales: { id: string }[] };
const STATUSES = ["NEW", "IN_PROGRESS", "WAITING_PARTS", "READY", "ISSUED", "CANCELLED"] as const;
type Status = (typeof STATUSES)[number];
const TONE: Record<Status, "neutral" | "info" | "warn" | "ok" | "bad" | "accent"> = { NEW: "info", IN_PROGRESS: "accent", WAITING_PARTS: "warn", READY: "ok", ISSUED: "neutral", CANCELLED: "bad" };
type Filter = "active" | "all" | Status;

export default function OrdersPage() {
  const { can } = useSession();
  const { demo } = useDemo();
  const enabled = !demo && can("orders.view");
  const { t } = useAccMsg();
  const status = (s: Status) => t(`ord.${s}`);
  const [filter, setFilter] = useState<Filter>("active");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ["orders"], queryFn: () => api<Order[]>("/orders"), enabled });

  if (!enabled)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("ord.title")} />
        <EmptyState icon={<Wrench size={24} />} title={demo ? t("demo") : t("noAccess")}>
          {t("ord.noRight")}
        </EmptyState>
      </div>
    );

  const all = list.data ?? [];
  const active = (o: Order) => o.status !== "ISSUED" && o.status !== "CANCELLED";
  const rows = all.filter((o) => (filter === "all" ? true : filter === "active" ? active(o) : o.status === filter));
  const count = (s: Status) => all.filter((o) => o.status === s).length;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("ord.title")}
        sub={t("ord.sub")}
        actions={
          can("orders.manage") ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
              {t("ord.accept")}
            </Button>
          ) : undefined
        }
      />
      <Tabs
        value={filter}
        onChange={setFilter}
        items={[
          { value: "active" as Filter, label: t("ord.active"), count: all.filter(active).length },
          { value: "READY" as Filter, label: status("READY"), count: count("READY") },
          { value: "WAITING_PARTS" as Filter, label: status("WAITING_PARTS"), count: count("WAITING_PARTS") },
          { value: "ISSUED" as Filter, label: status("ISSUED"), count: count("ISSUED") },
          { value: "all" as Filter, label: t("ord.all"), count: all.length },
        ]}
      />

      {list.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : list.error ? (
        <EmptyState title={t("error")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
          {list.error instanceof ApiError ? list.error.message : ""}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Wrench size={24} />}
          title={t("ord.empty")}
          action={
            can("orders.manage") && all.length === 0 ? (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
                {t("ord.accept")}
              </Button>
            ) : undefined
          }
        >
          {all.length === 0 ? t("ord.emptyText") : null}
        </EmptyState>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>{t("ord.number")}</Th>
                  <Th>{t("ord.customerItem")}</Th>
                  <Th>{t("status")}</Th>
                  <Th align="right">{t("ord.prepaySection")}</Th>
                  <Th align="right">{t("sum")}</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <Tr key={o.id} interactive onClick={() => setSelected(o.id)}>
                    <Td className="tnum font-medium text-ink">№ {o.number}</Td>
                    <Td className="max-w-0 min-w-56">
                      <span className="block truncate text-ink">{o.customer.fullName}</span>
                      <span className="block truncate text-xs text-ink-3">{o.itemName}</span>
                    </Td>
                    <Td>
                      <Badge tone={TONE[o.status]}>{status(o.status)}</Badge>
                    </Td>
                    <Td num className="text-ink-2">{o.prepaidAmount ? formatMoney(o.prepaidAmount) : "—"}</Td>
                    <Td num className="font-medium">{formatMoney(o.total)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="flex flex-col border-t border-line md:hidden">
            {rows.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => setSelected(o.id)} className="flex w-full items-start justify-between gap-3 border-b border-line py-3 text-left">
                  <span className="min-w-0">
                    <span className="block truncate text-base text-ink">
                      <span className="tnum text-ink-3">№ {o.number}</span> {o.customer.fullName}
                    </span>
                    <span className="block truncate text-sm text-ink-3">{o.itemName}</span>
                    <Badge tone={TONE[o.status]} className="mt-1.5">
                      {status(o.status)}
                    </Badge>
                  </span>
                  <span className="num shrink-0 text-base font-medium">{formatMoney(o.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {creating && (
        <OrderForm
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setSelected(id);
          }}
        />
      )}
      {selected && <OrderCard id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function OrderCard({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { t, dateLocale } = useAccMsg();
  const methodLabel = useMethodLabel();
  const status = (s: Status) => t(`ord.${s}`);
  const detail = useQuery({ queryKey: ["orders", id], queryFn: () => api<Order>(`/orders/${id}`) });
  const o = detail.data;
  const accounts = useQuery({ queryKey: ["money", "accounts"], queryFn: () => api<{ id: string; name: string; type: string }[]>("/money/accounts"), enabled: can("money.view") });
  const registers = useQuery({ queryKey: ["pos", "registers"], queryFn: () => api<{ id: string; name: string }[]>("/pos/registers"), enabled: can("pos.sale.create") });
  const [busy, setBusy] = useState(false);
  const [accountId, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [registerId, setRegister] = useState("");
  const [method, setMethod] = useState("CARD");
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [saleId, setSaleId] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      for (const key of ["orders", "money", "products", "pos"]) await qc.invalidateQueries({ queryKey: [key] });
    } catch (e) {
      toast({ tone: "bad", title: e instanceof ApiError ? e.message : t("error") });
    } finally {
      setBusy(false);
    }
  };
  const open = o && o.status !== "ISSUED" && o.status !== "CANCELLED";

  return (
    <Modal open side onClose={() => !busy && onClose()} title={o ? t("ord.orderNo", { n: o.number }) : t("ord.order")} description={o ? `${o.customer.fullName} · ${o.itemName}` : undefined} footer={<Button onClick={onClose}>{t("close")}</Button>}>
      {!o ? (
        detail.error ? (
          <p className="text-bad">{detail.error instanceof ApiError ? detail.error.message : t("error")}</p>
        ) : (
          <Skeleton className="h-40 w-full" />
        )
      ) : (
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[o.status]}>{status(o.status)}</Badge>
            {o.problem && <span className="text-sm text-ink-2">{o.problem}</span>}
          </div>
          <div className="grid grid-cols-3 border-y border-line py-4">
            {[
              [t("sum"), o.total],
              [t("ord.prepaySection"), o.prepaidAmount],
              [t("ord.toPay"), Math.max(0, o.total - o.prepaidAmount)],
            ].map(([k, v], i) => (
              <div key={k as string} className={cn(i > 0 && "border-l border-line pl-4")}>
                <p className="text-xs text-ink-3">{k}</p>
                <p className="num mt-1 text-md font-medium text-ink">{formatMoney(v as number)}</p>
              </div>
            ))}
          </div>

          <div>
            <h3 className="mb-1 text-sm font-semibold text-ink">{t("ord.lines")}</h3>
            <ul className="flex flex-col">
              {o.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0">
                  <span className="min-w-0 truncate text-ink-2">
                    {i.name} <span className="tnum text-ink-3">× {Number(i.quantity)}</span>
                  </span>
                  <span className="num shrink-0 text-ink">{formatMoney(i.total)}</span>
                </li>
              ))}
            </ul>
          </div>

          {can("orders.manage") && open && (
            <Field label={t("ord.status")}>
              <Select disabled={busy} value={o.status} onChange={(e) => void run(() => api(`/orders/${o.id}/status`, { method: "PATCH", body: { status: e.target.value } }))}>
                {STATUSES.filter((v) => v !== "ISSUED").map((v) => (
                  <option key={v} value={v}>
                    {status(v)}
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {can("orders.manage") && open && can("money.manage") && (
            <section className="flex flex-col gap-3 rounded-md border border-line p-4">
              <h3 className="text-sm font-semibold text-ink">{t("ord.prepaySection")}</h3>
              <p className="text-xs text-ink-3">{t("ord.prepayNote")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select aria-label={t("ord.bankAccount")} value={accountId} onChange={(e) => setAccount(e.target.value)}>
                  <option value="">{t("ord.bankAccount")}</option>
                  {accounts.data
                    ?.filter((a) => a.type === "BANK")
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </Select>
                <Input aria-label={t("ord.prepayAmount")} placeholder={t("ord.prepayAmount")} numeric inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} />
              </div>
              <div>
                <Button
                  disabled={busy || !accountId || !amount}
                  onClick={() =>
                    void run(async () => {
                      const pid = paymentId ?? crypto.randomUUID();
                      setPaymentId(pid);
                      await api(`/orders/${o.id}/prepay`, { body: { id: pid, accountId, amount: parseTenge(amount) } });
                      setPaymentId(null);
                      setAmount("");
                    })
                  }
                >
                  {t("ord.prepay")}
                </Button>
              </div>
            </section>
          )}

          {can("orders.manage") && o.status === "READY" && can("pos.sale.create") && (
            <section className="flex flex-col gap-3 rounded-md border border-accent-ink/40 bg-accent-soft/40 p-4">
              <h3 className="text-sm font-semibold text-ink">{t("ord.issueSection")}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Select aria-label={t("ord.register")} value={registerId} onChange={(e) => setRegister(e.target.value)}>
                  <option value="">{t("ord.pickRegister")}</option>
                  {registers.data?.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
                <Select aria-label={t("ord.surcharge")} value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="CARD">{methodLabel("CARD")}</option>
                  <option value="CASH">{methodLabel("CASH")}</option>
                  <option value="KASPI_QR">{methodLabel("KASPI_QR")}</option>
                </Select>
              </div>
              <div>
                <Button
                  variant="primary"
                  disabled={busy || !registerId}
                  onClick={() =>
                    void run(() => {
                      const sid = saleId ?? crypto.randomUUID();
                      setSaleId(sid);
                      return api(`/orders/${o.id}/issue`, { body: { id: sid, registerId, method } });
                    })
                  }
                >
                  {t("ord.issue")} · {formatMoney(Math.max(0, o.total - o.prepaidAmount))}
                </Button>
              </div>
            </section>
          )}

          {o.sales.map((s) => (
            <ReceiptActions key={s.id} saleId={s.id} />
          ))}

          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">{t("ord.history")}</h3>
            <ol className="flex flex-col gap-2 border-l border-line pl-4">
              {o.events.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-line-strong" />
                  <span className="text-ink">{status(e.toStatus)}</span> <span className="tnum text-ink-3">· {new Date(e.createdAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Modal>
  );
}

function OrderForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const { t } = useAccMsg();
  const customers = useQuery({ queryKey: ["orders", "customers"], queryFn: () => api<{ items: { id: string; fullName: string }[] }>("/customers?limit=100"), enabled: can("crm.customer.view") });
  const products = useQuery({ queryKey: ["products"], queryFn: () => api<{ id: string; name: string; price: number }[]>("/products") });
  const warehouses = useQuery({ queryKey: ["stock", "warehouses"], queryFn: () => api<{ id: string; name: string }[]>("/stock/warehouses") });
  const staff = useQuery({ queryKey: ["orders", "staff"], queryFn: () => api<{ id: string; user: { fullName: string; email: string } }[]>("/staff"), enabled: can("staff.view") });
  const [customerId, setCustomer] = useState("");
  const [warehouseId, setWarehouse] = useState("");
  const [assigneeId, setAssignee] = useState("");
  const [itemName, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [rows, setRows] = useState([{ variantId: "", quantity: "1" }]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const wh = warehouseId || (warehouses.data?.length === 1 ? warehouses.data[0]!.id : "");
  const price = (id: string) => products.data?.find((p) => p.id === id)?.price ?? 0;
  const total = rows.reduce((s, r) => s + Math.round(price(r.variantId) * (Number(r.quantity.replace(",", ".")) || 0)), 0);

  const create = async () => {
    setError("");
    const p = serviceOrderSchema.safeParse({ customerId, warehouseId: wh, assigneeId: assigneeId || undefined, itemName, problem, items: rows.map((r) => ({ variantId: r.variantId, quantity: Number(r.quantity.replace(",", ".")) })) });
    if (!p.success) return setError(p.error.issues[0]!.message);
    setBusy(true);
    try {
      const o = await api<Order>("/orders", { body: p.data });
      await qc.invalidateQueries({ queryKey: ["orders"] });
      onCreated(o.id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      side
      onClose={() => !busy && onClose()}
      title={t("ord.accept")}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-2">
            {t("sum")}: <span className="num font-medium text-ink">{formatMoney(total)}</span>
          </span>
          <span className="flex gap-2">
            <Button onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void create()}>
              {t("ord.create")}
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t("customer")}>
          <Select value={customerId} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">{t("pickCustomer")}</option>
            {customers.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.fullName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("ord.item")}>
          <Input value={itemName} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("ord.problem")} optional>
          <Input value={problem} onChange={(e) => setProblem(e.target.value)} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {(warehouses.data?.length ?? 0) > 1 && (
            <Field label={t("ord.warehouse")}>
              <Select value={wh} onChange={(e) => setWarehouse(e.target.value)}>
                <option value="">{t("ord.pickWarehouse")}</option>
                {warehouses.data?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label={t("ord.assignee")}>
            <Select value={assigneeId} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">{t("ord.unassigned")}</option>
              {staff.data?.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.user.fullName || w.user.email}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-2 text-sm font-medium text-ink">
            <ClipboardList size={16} className="text-ink-3" /> {t("ord.lines")}
          </p>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_5.5rem_auto] items-center gap-2">
              <Select aria-label={t("ord.line")} value={r.variantId} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, variantId: e.target.value } : x)))}>
                <option value="">{t("ord.pickLine")}</option>
                {products.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatMoney(p.price)}
                  </option>
                ))}
              </Select>
              <Input aria-label={t("quantity")} numeric inputMode="decimal" value={r.quantity} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/[^\d.,]/g, "") } : x)))} />
              <IconButton label={t("remove")} size="sm" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </IconButton>
            </div>
          ))}
          <div>
            <Button variant="ghost" icon={<Plus size={16} />} onClick={() => setRows((rs) => [...rs, { variantId: "", quantity: "1" }])}>
              {t("ord.addLine")}
            </Button>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-base text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
