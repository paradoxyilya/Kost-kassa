"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { stockTransferSchema } from "@kassa/shared";
import { Button, EmptyState, Field, Input, Select, Table, Th, Tr, Td, useToast } from "@kassa/ui";
import { api } from "@/lib/api";
import type { Product } from "@/lib/mock";
import { useStockMsg } from "@/lib/messages/stock";
export function StockTransfers({ products, canCreate }: { products: Product[]; canCreate: boolean }) {
  const qc = useQueryClient(); const toast = useToast(); const { t } = useStockMsg();
  const wh = useQuery({ queryKey: ["stock", "warehouses"], queryFn: () => api<{ id: string; name: string; branch: { name: string } }[]>("/stock/warehouses") });
  const [page, setPage] = useState(1);
  const docs = useQuery({ queryKey: ["stock", "documents", "TRANSFER", page], queryFn: () => api<{ total: number; items: { id: string; number: string; warehouse: string; comment: string | null; positions: number }[] }>(`/stock/documents?type=TRANSFER&page=${page}`) });
  const [source, setSource] = useState(""); const [target, setTarget] = useState(""); const [rows, setRows] = useState([{ variantId: "", quantity: "1" }]); const [busy, setBusy] = useState(false); const [id, setId] = useState<string | null>(null);
  const save = async () => {
    const key = id ?? crypto.randomUUID(); setId(key);
    const parsed = stockTransferSchema.safeParse({ id: key, warehouseId: source, targetWarehouseId: target, items: rows.map(r => ({ variantId: r.variantId, quantity: Number(r.quantity.replace(",", ".")) })) });
    if (!parsed.success) return toast({ tone: "bad", title: parsed.error.issues[0]!.message });
    setBusy(true); try { await api("/stock/transfers", { body: parsed.data }); await qc.invalidateQueries({ queryKey: ["stock"] }); await qc.invalidateQueries({ queryKey: ["products"] }); setRows([{ variantId: "", quantity: "1" }]); setId(null); toast({ title: t("moved") }); } catch (e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("moveFailed") }); } finally { setBusy(false); }
  };
  return <div className="space-y-4">{(wh.error || docs.error) && <p role="alert">{t("trLoadFailed")}</p>}
    {canCreate && <div className="space-y-3 rounded border border-line p-4"><div className="flex gap-3">{([[source, setSource, t("fromWh")], [target, setTarget, t("toWh")]] as const).map(([value, setter, label], i) => <Field key={i} label={label}><Select value={value} onChange={e => setter(e.target.value)}><option value="">{t("pickWh")}</option>{wh.data?.map(w => <option key={w.id} value={w.id}>{w.branch.name} / {w.name}</option>)}</Select></Field>)}</div>
      {rows.map((r, i) => <div key={i} className="flex gap-2"><Field label={t("product")}><Select value={r.variantId} onChange={e => setRows(rs => rs.map((x,j) => j === i ? { ...x, variantId: e.target.value } : x))}><option value="">{t("pickProduct")}</option>{products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field><Field label={t("quantity")}><Input value={r.quantity} onChange={e => setRows(rs => rs.map((x,j) => j === i ? { ...x, quantity: e.target.value } : x))} /></Field><Button onClick={() => setRows(rs => rs.filter((_,j) => j !== i))}>{t("remove")}</Button></div>)}
      <Button onClick={() => setRows(rs => [...rs, { variantId: "", quantity: "1" }])}>{t("addProduct")}</Button> <Button disabled={busy} onClick={save}>{t("move")}</Button>
    </div>}
    {docs.data?.total === 0 && <EmptyState title={t("noTransfers")}>{t("noTransfersText")}</EmptyState>}
    <Table><thead><Tr><Th>{t("number")}</Th><Th>{t("fromWh")}</Th><Th>{t("positions")}</Th></Tr></thead><tbody>{docs.data?.items.map(d => <Tr key={d.id}><Td>{d.number}</Td><Td>{d.warehouse}</Td><Td>{d.positions}</Td></Tr>)}</tbody></Table>
    <Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t("back")}</Button> <Button disabled={page * 20 >= (docs.data?.total ?? 0)} onClick={() => setPage(p => p + 1)}>{t("next")}</Button>
  </div>;
}
