"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { warehouseSchema, cashRegisterSchema, branchSchema } from "@kassa/shared";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button, Field, IconButton, Input, Select, Modal, Skeleton, Table, Th, Tr, Td, useConfirm, useToast } from "@kassa/ui";
import { api } from "@/lib/api";
import { useDemo } from "@/lib/demo";
import { useSetMsg } from "@/lib/messages/settings";
type Row = { id: string; name: string; branchId?: string; warehouseId?: string; registrationNumber?: string | null; serialNumber?: string | null; address?: string | null; phone?: string | null };
type Kind = "branches" | "warehouses" | "registers";
export function LocationSettings() {
  const { demo } = useDemo(); const qc = useQueryClient(); const toast = useToast(); const confirm = useConfirm(); const { t } = useSetMsg();
  const list = useQuery({ queryKey: ["locations"], queryFn: () => api<{ warehouses: Row[]; registers: Row[] }>("/locations"), enabled: !demo });
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<Row[]>("/branches"), enabled: !demo });
  const [form, setForm] = useState<{ kind: Kind; row?: Row } | null>(null);
  const [name, setName] = useState(""); const [branchId, setBranch] = useState(""); const [warehouseId, setWarehouse] = useState(""); const [registrationNumber, setRegistration] = useState(""); const [serialNumber, setSerial] = useState(""); const [address, setAddress] = useState(""); const [phone, setPhone] = useState(""); const [busy, setBusy] = useState(false);
  const open = (kind: Kind, row?: Row) => { setForm({ kind, row }); setName(row?.name ?? ""); setBranch(row?.branchId ?? ""); setWarehouse(row?.warehouseId ?? ""); setRegistration(row?.registrationNumber ?? ""); setSerial(row?.serialNumber ?? ""); setAddress(row?.address ?? ""); setPhone(row?.phone ?? ""); };
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ["locations"] }); await qc.invalidateQueries({ queryKey: ["branches"] }); await qc.invalidateQueries({ queryKey: ["stock", "warehouses"] }); await qc.invalidateQueries({ queryKey: ["pos", "registers"] }); };
  const url = (kind: Kind) => kind === "branches" ? "/branches" : `/locations/${kind}`;
  const save = async () => {
    if (!form) return;
    const parsed = (form.kind === "registers" ? cashRegisterSchema : form.kind === "warehouses" ? warehouseSchema : branchSchema).safeParse({ name, branchId, warehouseId, registrationNumber, serialNumber, address: address || undefined, phone: phone || undefined });
    if (!parsed.success) return toast({ tone: "bad", title: parsed.error.issues[0]!.message });
    setBusy(true); try { await api(url(form.kind) + (form.row ? `/${form.row.id}` : ""), { method: form.row ? "PATCH" : "POST", body: parsed.data }); await refresh(); setForm(null); } catch (e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("loc.saveFailed") }); } finally { setBusy(false); }
  };
  const remove = async (kind: Kind, row: Row) => { if (!(await confirm({ title: t("loc.deleteQ", { name: row.name }), danger: true, confirmLabel: t("del") }))) return; try { await api(`${url(kind)}/${row.id}`, { method: "DELETE" }); await refresh(); } catch (e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("loc.deleteFailed") }); } };
  if (demo) return <p className="text-base text-ink-2">{t("loc.demo")}</p>;
  const loading = list.isPending || branches.isPending;
  return <div className="space-y-8">{(list.error || branches.error) && <p role="alert" className="text-base text-bad">{t("loc.loadFailed")}</p>}
    {([['branches', t("loc.branches"), branches.data], ['warehouses', t("loc.warehouses"), list.data?.warehouses], ['registers', t("loc.registers"), list.data?.registers]] as [Kind, string, Row[] | undefined][]).map(([kind, title, rows]) => <section key={kind} className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="text-md font-semibold text-ink">{title}</h2><Button size="sm" icon={<Plus size={16} />} onClick={() => open(kind)}>{t("loc.add")}</Button></div>
      {loading ? <div className="space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div> :
      <div className="overflow-x-auto"><Table><thead><Tr><Th>{t("name")}</Th><Th>{t("loc.branch")}</Th><Th align="right"><span className="sr-only">{t("loc.actions")}</span></Th></Tr></thead><tbody>{rows?.map(row => <Tr key={row.id}><Td className="font-medium text-ink">{row.name}</Td><Td className="text-ink-2">{branches.data?.find(b => b.id === row.branchId)?.name ?? "—"}</Td><Td align="right"><span className="inline-flex gap-1"><IconButton label={t("loc.edit")} size="sm" onClick={() => open(kind, row)}><Pencil size={16} /></IconButton><IconButton label={t("del")} size="sm" className="text-bad" onClick={() => void remove(kind, row)}><Trash2 size={16} /></IconButton></span></Td></Tr>)}</tbody></Table></div>}</section>)}
    <Modal open={!!form} onClose={() => !busy && setForm(null)} title={form?.row ? t("loc.edit") : t("loc.add")}><div className="space-y-3"><Field label={t("name")}><Input value={name} onChange={e => setName(e.target.value)} /></Field>
      {form?.kind === "branches" ? <><Field label={t("address")}><Input value={address} onChange={e => setAddress(e.target.value)} /></Field><Field label={t("phone")}><Input value={phone} onChange={e => setPhone(e.target.value)} /></Field></> : <Field label={t("loc.branch")}><Select disabled={!!form?.row} value={branchId} onChange={e => { setBranch(e.target.value); setWarehouse(""); }}><option value="">{t("loc.pickBranch")}</option>{branches.data?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
      {form?.kind === "registers" && <><Field label={t("loc.warehouse")}><Select value={warehouseId} onChange={e => setWarehouse(e.target.value)}><option value="">{t("loc.pickWarehouse")}</option>{list.data?.warehouses.filter(w => w.branchId === branchId).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</Select></Field><Field label={t("loc.rnm")}><Input value={registrationNumber} onChange={e => setRegistration(e.target.value)} /></Field><Field label={t("loc.serial")}><Input value={serialNumber} onChange={e => setSerial(e.target.value)} /></Field></>}
      <Button disabled={busy} onClick={save}>{t("save")}</Button></div></Modal>
  </div>;
}
