"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileCheck2, FileJson, FileText, Plus, Printer, Trash2 } from "lucide-react";
import { documentSchema, escapeReceiptHtml } from "@kassa/shared";
import { Badge, Button, EmptyState, Field, formatMoney, IconButton, Input, Modal, Select, Skeleton, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { EsfModal } from "@/components/esf-modal";
import { api, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { parseTenge } from "@/lib/pos";
import { useAccMsg } from "@/lib/messages/accounting";
import { useEsfMsg } from "@/lib/messages/esf";

const TYPES = ["INVOICE", "WAYBILL", "ACT", "ESF", "SNT"] as const;
type DocType = (typeof TYPES)[number];
type Row = { id: string; type: DocType; status: string; number: string; date: string; total: number; customer: { fullName: string } | null };
type Doc = Row & { vatTotal: number; payload: { organization: { name: string; legalName: string | null; bin: string | null; address: string | null }; customer: { fullName: string; bin: string | null; address: string | null } }; items: { name: string; quantity: number; unitName: string; price: number; total: number }[] };
type Line = { name: string; unitName: string; quantity: string; price: string; tnvedCode: string };

const STATUS_TONE: Record<string, "ok" | "bad" | "info" | "neutral"> = { ACCEPTED: "ok", REJECTED: "bad", CANCELLED: "bad", SENT: "info" };
const num = (v: string) => Number(v.replace(/\s/g, "").replace(",", ".")) || 0;

export default function DocumentsPage() {
  const { t, locale, dateLocale } = useAccMsg();
  const em = useEsfMsg();
  const { can } = useSession();
  const { demo } = useDemo();
  const toast = useToast();
  const enabled = !demo && can("edo.view");
  const [filter, setFilter] = useState<"all" | DocType>("all");
  const [creating, setCreating] = useState(false);
  const [esfId, setEsfId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const label = (v: string) => ((TYPES as readonly string[]).includes(v) ? t(`doc.${v as DocType}`) : v);
  const day = (iso: string) => new Date(iso).toLocaleDateString(dateLocale, { day: "numeric", month: "short", year: "numeric" });

  const list = useQuery({ queryKey: ["documents"], queryFn: () => api<Row[]>("/documents"), enabled });
  const rows = (list.data ?? []).filter((d) => filter === "all" || d.type === filter);

  const withDoc = async (id: string, fn: (d: Doc) => void | Promise<void>) => {
    setBusyId(id);
    try {
      await fn(await api<Doc>(`/documents/${id}`));
    } catch (e) {
      toast({ tone: "bad", title: e instanceof ApiError ? e.message : t("error") });
    } finally {
      setBusyId(null);
    }
  };

  // печатная форма на языке интерфейса
  const print = (id: string) =>
    withDoc(id, async (d) => {
      const o = d.payload.organization;
      const c = d.payload.customer;
      const lines = [
        t("doc.head", { type: label(d.type), n: d.number, d: d.date.slice(0, 10) }),
        t("doc.draft"),
        t("doc.supplier", { name: o.legalName || o.name, bin: o.bin || t("doc.noBin"), addr: o.address || "" }),
        t("doc.buyer", { name: c.fullName, bin: c.bin || t("doc.noBin"), addr: c.address || "" }),
        ...d.items.map((i, n) => `${n + 1}. ${i.name} — ${i.quantity} ${i.unitName} × ${formatMoney(i.price)} = ${formatMoney(i.total)}`),
        t("doc.total", { x: formatMoney(d.total) }),
        t("doc.vat", { x: formatMoney(d.vatTotal) }),
        t("doc.sign"),
        ...(d.type === "ESF" || d.type === "SNT" ? [t("doc.notSent")] : []),
      ];
      const frame = document.createElement("iframe");
      frame.style.cssText = "position:fixed;width:0;height:0;border:0";
      const loaded = new Promise<void>((resolve) => (frame.onload = () => resolve()));
      frame.srcdoc = `<!doctype html><html lang="${locale}"><meta charset="utf-8"><title>${escapeReceiptHtml(label(d.type))}</title><style>@page{size:A4;margin:15mm}pre{white-space:pre-wrap;font:14px sans-serif;line-height:1.8}</style><pre>${escapeReceiptHtml(lines.join("\n\n"))}</pre></html>`;
      document.body.appendChild(frame);
      await loaded;
      frame.contentWindow?.addEventListener("afterprint", () => frame.remove(), { once: true });
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 60000);
    });

  const download = (id: string) =>
    withDoc(id, (d) => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${d.type}-${d.number}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

  if (!enabled)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("doc.title")} />
        <EmptyState icon={<FileText size={24} />} title={demo ? t("demo") : t("noAccess")}>
          {t("doc.noRight")}
        </EmptyState>
      </div>
    );

  const count = (ty: DocType) => list.data?.filter((d) => d.type === ty).length ?? 0;
  const actions = (d: Row) => (
    <div className="flex items-center justify-end gap-1">
      <IconButton label={t("doc.print")} size="sm" disabled={busyId === d.id} onClick={() => void print(d.id)}>
        <Printer size={16} />
      </IconButton>
      <IconButton label={t("doc.json")} size="sm" disabled={busyId === d.id} onClick={() => void download(d.id)}>
        <FileJson size={16} />
      </IconButton>
      {(d.type === "ESF" || d.type === "SNT") && (
        <Button size="sm" variant="primary" icon={<FileCheck2 size={14} />} onClick={() => setEsfId(d.id)}>
          {d.type === "SNT" ? em.t("snt") : em.t("esf")}
        </Button>
      )}
    </div>
  );
  const status = (d: Row) => (d.type === "ESF" || d.type === "SNT" ? <Badge tone={STATUS_TONE[d.status] ?? "neutral"}>{em.t(`st.${d.status}` as never)}</Badge> : null);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("doc.title")}
        sub={t("doc.sub")}
        actions={
          can("edo.manage") ? (
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
              {t("doc.create")}
            </Button>
          ) : undefined
        }
      />
      <Tabs value={filter} onChange={setFilter} items={[{ value: "all" as const, label: t("doc.allTypes"), count: list.data?.length }, ...TYPES.map((ty) => ({ value: ty, label: label(ty), count: count(ty) }))]} />

      {list.isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : list.error ? (
        <EmptyState title={t("error")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
          {list.error instanceof ApiError ? list.error.message : ""}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<FileText size={24} />}
          title={t("doc.empty")}
          action={
            can("edo.manage") ? (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCreating(true)}>
                {t("doc.create")}
              </Button>
            ) : undefined
          }
        >
          {t("doc.emptyText")}
        </EmptyState>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>{t("doc.doc")}</Th>
                  <Th>{t("customer")}</Th>
                  <Th>{t("date")}</Th>
                  <Th align="right">{t("sum")}</Th>
                  <Th className="w-56" />
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <Tr key={d.id}>
                    <Td>
                      <span className="flex items-center gap-2 text-ink">
                        {label(d.type)} <span className="tnum text-ink-3">№ {d.number}</span> {status(d)}
                      </span>
                    </Td>
                    <Td className="max-w-0 min-w-40 truncate text-ink-2">{d.customer?.fullName ?? "—"}</Td>
                    <Td className="tnum whitespace-nowrap text-ink-2">{day(d.date)}</Td>
                    <Td num>{formatMoney(d.total)}</Td>
                    <Td>{actions(d)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="flex flex-col border-t border-line md:hidden">
            {rows.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 border-b border-line py-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-base text-ink">
                      {label(d.type)} <span className="tnum text-ink-3">№ {d.number}</span>
                    </span>
                    <span className="block truncate text-sm text-ink-3">
                      {d.customer?.fullName ?? "—"} · {day(d.date)}
                    </span>
                  </span>
                  <span className="num shrink-0 text-base text-ink">{formatMoney(d.total)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  {status(d) ?? <span />}
                  {actions(d)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {creating && <DocumentForm onClose={() => setCreating(false)} label={label} />}
      {esfId && <EsfModal id={esfId} onClose={() => setEsfId(null)} />}
    </div>
  );
}

function DocumentForm({ onClose, label }: { onClose: () => void; label: (v: string) => string }) {
  const { t } = useAccMsg();
  const { can } = useSession();
  const qc = useQueryClient();
  const [type, setType] = useState<DocType>("INVOICE");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [customerId, setCustomer] = useState("");
  const [rows, setRows] = useState<Line[]>([{ name: "", unitName: t("doc.defaultUnit"), quantity: "1", price: "", tnvedCode: "" }]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const customers = useQuery({ queryKey: ["documents", "customers"], queryFn: () => api<{ items: { id: string; fullName: string }[] }>("/customers?limit=100"), enabled: can("crm.customer.view") });
  const set = (i: number, k: keyof Line, v: string) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const total = rows.reduce((s, r) => s + Math.round(num(r.quantity) * (parseTenge(r.price) ?? 0)), 0);

  const save = async () => {
    setError("");
    const p = documentSchema.safeParse({ type, date, customerId, items: rows.map(({ tnvedCode, ...r }) => ({ ...r, quantity: num(r.quantity), price: parseTenge(r.price), ...(tnvedCode.trim() ? { tnvedCode: tnvedCode.trim() } : {}) })) });
    if (!p.success) return setError(p.error.issues[0]!.message);
    setBusy(true);
    try {
      await api("/documents", { body: p.data });
      await qc.invalidateQueries({ queryKey: ["documents"] });
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      side
      onClose={() => !busy && onClose()}
      title={t("doc.new")}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-ink-2">
            {t("doc.linesTotal")}: <span className="num font-medium text-ink">{formatMoney(total)}</span>
          </span>
          <span className="flex gap-2">
            <Button onClick={onClose}>{t("cancel")}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void save()}>
              {busy ? t("saving") : t("doc.saveDraft")}
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("doc.type")}>
            <Select value={type} onChange={(e) => setType(e.target.value as DocType)}>
              {TYPES.map((v) => (
                <option key={v} value={v}>
                  {label(v)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("date")}>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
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

        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-ink">{t("doc.lines")}</p>
          {type === "SNT" && <p className="text-sm text-ink-2">{t("doc.tnvedHint")}</p>}
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-md border border-line p-3">
              <div className="grid min-w-0 grid-cols-2 gap-2">
                <div className="col-span-2">
                  <Input aria-label={t("doc.lineName")} placeholder={t("doc.lineName")} value={r.name} onChange={(e) => set(i, "name", e.target.value)} />
                </div>
                <Input aria-label={t("quantity")} placeholder={t("quantity")} numeric inputMode="decimal" value={r.quantity} onChange={(e) => set(i, "quantity", e.target.value.replace(/[^\d.,]/g, ""))} />
                <Input aria-label={t("doc.unit")} placeholder={t("doc.unit")} value={r.unitName} onChange={(e) => set(i, "unitName", e.target.value)} />
                {type === "SNT" && (
                  <div className="col-span-2">
                    <Input aria-label={t("doc.tnved")} placeholder={t("doc.tnved")} numeric inputMode="numeric" maxLength={10} value={r.tnvedCode} onChange={(e) => set(i, "tnvedCode", e.target.value.replace(/\D/g, ""))} />
                  </div>
                )}
                <div className="col-span-2">
                  <Input aria-label={t("doc.price")} placeholder={t("doc.price")} numeric inputMode="decimal" value={r.price} onChange={(e) => set(i, "price", e.target.value.replace(/[^\d.,\s]/g, ""))} />
                </div>
              </div>
              <IconButton label={t("remove")} size="sm" disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                <Trash2 size={16} />
              </IconButton>
            </div>
          ))}
          <div>
            <Button variant="ghost" icon={<Plus size={16} />} onClick={() => setRows((rs) => [...rs, { name: "", unitName: t("doc.defaultUnit"), quantity: "1", price: "", tnvedCode: "" }])}>
              {t("doc.addRow")}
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
