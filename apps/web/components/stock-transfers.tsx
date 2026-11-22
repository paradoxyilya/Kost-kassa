"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, ArrowRightLeft, Plus, Trash2 } from "lucide-react";
import { stockTransferSchema } from "@kassa/shared";
import { Button, EmptyState, Field, formatMoney, formatNumber, IconButton, Input, Modal, Select, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { Pagination } from "@/lib/admin";
import type { Product } from "@/lib/mock";
import { useStockMsg } from "@/lib/messages/stock";

type Warehouse = { id: string; name: string; branch: { name: string } };
type Row = { id: string; number: string; warehouse: string; comment: string | null; positions: number; postedAt: string; totalCost: number | null };
const PAGE = 20;

// перемещения между складами: журнал + форма в боковой панели
export function StockTransfers({ products, canCreate }: { products: Product[]; canCreate: boolean }) {
  const { t, dateLocale } = useStockMsg();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const wh = useQuery({ queryKey: ["stock", "warehouses"], queryFn: () => api<Warehouse[]>("/stock/warehouses") });
  const docs = useQuery({ queryKey: ["stock", "documents", "TRANSFER", page], queryFn: () => api<{ total: number; items: Row[] }>(`/stock/documents?type=TRANSFER&page=${page}&limit=${PAGE}`), placeholderData: keepPreviousData });
  const enoughWarehouses = (wh.data?.length ?? 0) >= 2;
  const d = docs.data;

  return (
    <div className="flex flex-col gap-4">
      {canCreate && enoughWarehouses && !!d?.items.length && (
        <div className="flex justify-end">
          <Button variant="primary" icon={<ArrowRightLeft size={16} />} onClick={() => setCreating(true)}>
            {t("newTransfer")}
          </Button>
        </div>
      )}
      {docs.isLoading ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : docs.error || wh.error ? (
        <EmptyState title={t("trLoadFailed")} action={<Button onClick={() => void docs.refetch()}>{t("retry")}</Button>}>
          {(docs.error ?? wh.error) instanceof ApiError ? ((docs.error ?? wh.error) as ApiError).message : ""}
        </EmptyState>
      ) : !d?.items.length ? (
        <EmptyState
          icon={<ArrowRightLeft size={24} />}
          title={t("noTransfers")}
          action={
            canCreate && enoughWarehouses ? (
              <Button variant="primary" onClick={() => setCreating(true)} disabled={!products.length}>
                {t("newTransfer")}
              </Button>
            ) : undefined
          }
        >
          {t("noTransfersText")}
        </EmptyState>
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>№</Th>
                <Th>{t("date")}</Th>
                <Th>{t("fromWh")}</Th>
                <Th className="hidden md:table-cell">{t("comment")}</Th>
                <Th align="right">{t("positions")}</Th>
                <Th align="right" className="hidden sm:table-cell">{t("sum")}</Th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((r) => (
                <Tr key={r.id}>
                  <Td className="tnum font-medium">{r.number}</Td>
                  <Td className="tnum whitespace-nowrap text-ink-2">{new Date(r.postedAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Td>
                  <Td className="text-ink-2">{r.warehouse}</Td>
                  <Td className="hidden max-w-0 min-w-40 truncate text-ink-2 md:table-cell">{r.comment ?? "—"}</Td>
                  <Td num>{r.positions}</Td>
                  <Td num className="hidden sm:table-cell">{r.totalCost == null ? "—" : formatMoney(r.totalCost)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          {d.total > PAGE && <Pagination page={page} pageSize={PAGE} total={d.total} onPage={setPage} />}
        </>
      )}
      {creating && <TransferForm products={products} warehouses={wh.data ?? []} onClose={() => setCreating(false)} />}
    </div>
  );
}

function TransferForm({ products, warehouses, onClose }: { products: Product[]; warehouses: Warehouse[]; onClose: () => void }) {
  const { t } = useStockMsg();
  const qc = useQueryClient();
  const toast = useToast();
  const [source, setSource] = useState(warehouses[0]?.id ?? "");
  const [target, setTarget] = useState(warehouses[1]?.id ?? "");
  const [comment, setComment] = useState("");
  const [rows, setRows] = useState([{ variantId: "", quantity: "1" }]);
  // ключ перемещения живёт пока открыта форма: повтор после обрыва связи не проведёт дважды
  const [id] = useState(() => crypto.randomUUID());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const byId = new Map(products.map((p) => [p.id, p]));
  const name = (w: Warehouse) => `${w.branch.name} / ${w.name}`;

  const save = async () => {
    setError("");
    const parsed = stockTransferSchema.safeParse({ id, warehouseId: source, targetWarehouseId: target, comment: comment.trim() || undefined, items: rows.map((r) => ({ variantId: r.variantId, quantity: Number(r.quantity.replace(",", ".")) })) });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    try {
      await api("/stock/transfers", { body: parsed.data });
      await qc.invalidateQueries({ queryKey: ["stock"] });
      await qc.invalidateQueries({ queryKey: ["products"] });
      toast({ tone: "ok", title: t("moved") });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("moveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      side
      onClose={() => !busy && onClose()}
      title={t("newTransfer")}
      footer={
        <>
          <Button onClick={onClose}>{t("close")}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? t("posting") : t("move")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <Field label={t("fromWh")}>
            <Select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">{t("pickWh")}</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {name(w)}
                </option>
              ))}
            </Select>
          </Field>
          <ArrowRight size={18} className="mb-3 hidden text-ink-3 sm:block" />
          <Field label={t("toWh")}>
            <Select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">{t("pickWh")}</option>
              {warehouses
                .filter((w) => w.id !== source)
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {name(w)}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <div className="flex flex-col gap-2">
          {rows.map((r, i) => {
            const p = byId.get(r.variantId);
            return (
              <div key={i} className="grid grid-cols-[1fr_5.5rem_auto] items-start gap-2">
                <div className="min-w-0">
                  <Select aria-label={t("product")} value={r.variantId} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, variantId: e.target.value } : x)))}>
                    <option value="">{t("pickProduct")}</option>
                    {products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name}
                      </option>
                    ))}
                  </Select>
                  {p && (
                    <p className="mt-1 text-xs text-ink-3">
                      {t("have")}: {formatNumber(p.stock)} {p.unit}
                    </p>
                  )}
                </div>
                <Input aria-label={t("quantity")} numeric inputMode="decimal" value={r.quantity} onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, quantity: e.target.value.replace(/[^\d.,]/g, "") } : x)))} />
                <IconButton label={t("remove")} size="sm" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                  <Trash2 size={16} />
                </IconButton>
              </div>
            );
          })}
          <div>
            <Button variant="ghost" icon={<Plus size={16} />} onClick={() => setRows((rs) => [...rs, { variantId: "", quantity: "1" }])}>
              {t("addProduct")}
            </Button>
          </div>
        </div>
        <Field label={t("comment")} optional>
          <Input value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} placeholder={t("commentPh")} />
        </Field>
        {error && (
          <p role="alert" className="text-base text-bad">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
