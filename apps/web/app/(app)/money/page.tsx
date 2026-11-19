"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { moneyOperationSchema, moneyAccountSchema, moneyCategorySchema } from "@kassa/shared";
import { Button, EmptyState, Field, Input, Modal, Select, Table, Td, Th, Tr, formatMoney, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { useSession } from "@/lib/session";
import { useDemo } from "@/lib/demo";
import { api } from "@/lib/api";
import { parseTenge } from "@/lib/pos";
import { useAccMsg } from "@/lib/messages/accounting";
type Account = { id: string; name: string; balance: number };
type Category = { id: string; name: string; direction: string };
type Row = { id: string; occurredAt: string; type: string; amount: number; account: { name: string }; toAccount: { name: string } | null; category: { name: string } | null; comment: string | null };
const TYPES = ["INCOME", "EXPENSE", "TRANSFER"] as const;
type OpType = (typeof TYPES)[number];
export default function MoneyPage() {
  const { can } = useSession(); const { demo } = useDemo(); const qc = useQueryClient(); const toast = useToast(); const { t, dateLocale } = useAccMsg();
  const label = (v: string) => ((TYPES as readonly string[]).includes(v) ? t(`money.${v as OpType}`) : v);
  const enabled = !demo && can("money.view");
  const [accountId, setAccountId] = useState(""); const [categoryId, setCategoryId] = useState(""); const [type, setType] = useState("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [page, setPage] = useState(1);
  const [form, setForm] = useState<"operation" | "account" | "category" | null>(null);
  const [operation, setOperation] = useState("INCOME"); const [source, setSource] = useState(""); const [target, setTarget] = useState(""); const [category, setCategory] = useState(""); const [amount, setAmount] = useState(""); const [comment, setComment] = useState(""); const [name, setName] = useState(""); const [accountType, setAccountType] = useState("BANK"); const [branch, setBranch] = useState("");
  const [request, setRequest] = useState({ id: "", occurredAt: "" }); const [busy, setBusy] = useState(false);
  const accounts = useQuery({ queryKey: ["money", "accounts"], queryFn: () => api<Account[]>("/money/accounts"), enabled });
  const categories = useQuery({ queryKey: ["money", "categories"], queryFn: () => api<Category[]>("/money/categories"), enabled });
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<{ id: string; name: string }[]>("/branches"), enabled });
  const params = new URLSearchParams({ page: String(page), ...(accountId ? { accountId } : {}), ...(categoryId ? { categoryId } : {}), ...(type ? { type } : {}), ...(from ? { from: new Date(from).toISOString() } : {}), ...(to ? { to: new Date(new Date(to).getTime() + 86400000).toISOString() } : {}) });
  const list = useQuery({ queryKey: ["money", "list", params.toString()], queryFn: () => api<{ total: number; items: Row[] }>(`/money/transactions?${params}`), enabled });
  const flow = useQuery({ queryKey: ["money", "flow", params.toString()], queryFn: () => api<{ month: string; income: number; expense: number; net: number }[]>(`/money/cashflow?${params}`), enabled });
  const open = (kind: typeof form) => { setRequest({ id: crypto.randomUUID(), occurredAt: new Date().toISOString() }); setAmount(""); setName(""); setComment(""); setForm(kind); };
  const save = async () => {
    const parsed = form === "operation" ? moneyOperationSchema.safeParse({ ...request, type: operation, accountId: source, toAccountId: target || undefined, categoryId: category || undefined, amount: parseTenge(amount), comment }) : form === "account" ? moneyAccountSchema.safeParse({ name, type: accountType, branchId: branch || undefined }) : moneyCategorySchema.safeParse({ name, direction: operation === "EXPENSE" ? "EXPENSE" : "INCOME" });
    if (!parsed.success) return toast({ tone: "bad", title: parsed.error.issues[0]!.message });
    setBusy(true);
    try { await api(`/money/${form === "operation" ? "transactions" : form === "account" ? "accounts" : "categories"}`, { body: parsed.data }); await qc.invalidateQueries({ queryKey: ["money"] }); setForm(null); toast({ title: t("saved") }); }
    catch (e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("saveFailed") }); } finally { setBusy(false); }
  };
  if (!enabled) return <><PageHeader title={t("money.title")} /><EmptyState title={demo ? t("money.demoTitle") : t("noAccess")}>{demo ? t("money.demo") : t("money.noRight")}</EmptyState></>;
  return <div className="space-y-6"><PageHeader title={t("money.title")} sub={t("money.sub")} actions={can("money.manage") ? <><Button onClick={() => open("account")}>{t("money.newAccount")}</Button><Button onClick={() => open("category")}>{t("money.category")}</Button><Button onClick={() => open("operation")}>{t("money.operation")}</Button></> : undefined} />
    {(accounts.error || categories.error || list.error || flow.error) && <p role="alert">{t("money.loadFailed")}</p>}
    {accounts.isLoading && <p>{t("money.loadingAccounts")}</p>}
    <div className="grid gap-3 sm:grid-cols-3">{accounts.data?.map(a => <div key={a.id} className="rounded border border-line bg-surface p-4"><p>{a.name}</p><strong>{formatMoney(a.balance)}</strong></div>)}</div>
    <div className="flex flex-wrap gap-3" onChange={() => setPage(1)}>
      <Field label={t("money.account")}><Select value={accountId} onChange={e => setAccountId(e.target.value)}><option value="">{t("money.allAccounts")}</option>{accounts.data?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
      <Field label={t("money.category")}><Select value={categoryId} onChange={e => setCategoryId(e.target.value)}><option value="">{t("money.allCategories")}</option>{categories.data?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
      <Field label={t("money.type")}><Select value={type} onChange={e => setType(e.target.value)}><option value="">{t("money.allOps")}</option>{TYPES.map(v => <option key={v} value={v}>{label(v)}</option>)}</Select></Field>
      <Field label={t("from")}><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field><Field label={t("to")}><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
    </div>
    <Table><thead><Tr><Th>{t("date")}</Th><Th>{t("money.operation")}</Th><Th>{t("money.account")}</Th><Th>{t("money.catComment")}</Th><Th>{t("sum")}</Th></Tr></thead><tbody>{list.data?.items.map(r => <Tr key={r.id}><Td>{new Date(r.occurredAt).toLocaleString(dateLocale)}</Td><Td>{label(r.type)}</Td><Td>{r.account.name}{r.toAccount ? ` → ${r.toAccount.name}` : ""}</Td><Td>{r.category?.name}<br />{r.comment}</Td><Td>{formatMoney(r.amount)}</Td></Tr>)}</tbody></Table>
    {list.data?.total === 0 && <EmptyState title={t("money.empty")}>{t("money.emptyText")}</EmptyState>}
    <div className="flex gap-3"><Button disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t("back")}</Button><span>{t("money.page", { n: page })}</span><Button disabled={page * 25 >= (list.data?.total ?? 0)} onClick={() => setPage(p => p + 1)}>{t("next")}</Button></div>
    <h2 className="text-lg font-semibold">{t("money.flow")}</h2><Table><thead><Tr><Th>{t("money.month")}</Th><Th>{t("money.INCOME")}</Th><Th>{t("money.EXPENSE")}</Th><Th>{t("money.net")}</Th></Tr></thead><tbody>{flow.data?.map(r => <Tr key={r.month}><Td>{r.month}</Td><Td>{formatMoney(r.income)}</Td><Td>{formatMoney(r.expense)}</Td><Td>{formatMoney(r.net)}</Td></Tr>)}</tbody></Table>
    <Modal open={!!form} onClose={() => !busy && setForm(null)} title={form === "operation" ? t("money.opTitle") : form === "account" ? t("money.newAccount") : t("money.newCategory")}>
      <div className="space-y-4">
        {form !== "operation" && <Field label={t("money.name")}><Input value={name} onChange={e => setName(e.target.value)} /></Field>}
        {form === "account" ? <><Field label={t("money.accountType")}><Select value={accountType} onChange={e => setAccountType(e.target.value)}><option value="BANK">{t("money.BANK")}</option><option value="CASH">{t("money.CASH")}</option><option value="EWALLET">{t("money.EWALLET")}</option></Select></Field><Field label={t("branch")}><Select value={branch} onChange={e => setBranch(e.target.value)}><option value="">{t("money.common")}</option>{branches.data?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field></> : <Field label={t("money.direction")}><Select value={operation} onChange={e => { setOperation(e.target.value); setCategory(""); }}>{TYPES.filter(v => form === "operation" || v !== "TRANSFER").map(v => <option key={v} value={v}>{label(v)}</option>)}</Select></Field>}
        {form === "operation" && <><Field label={t("money.fromTo")}><Select value={source} onChange={e => setSource(e.target.value)}><option value="">{t("money.pickAccount")}</option>{accounts.data?.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
        {operation === "TRANSFER" ? <Field label={t("money.toAccount")}><Select value={target} onChange={e => setTarget(e.target.value)}><option value="">{t("money.pickOther")}</option>{accounts.data?.filter(a => a.id !== source).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field> : <Field label={t("money.category")}><Select value={category} onChange={e => setCategory(e.target.value)}><option value="">{t("money.pickCategory")}</option>{categories.data?.filter(c => c.direction === operation).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
        <Field label={t("money.amount")}><Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></Field><Field label={t("money.comment")}><Input value={comment} onChange={e => setComment(e.target.value)} /></Field></>}
        <Button disabled={busy} onClick={save}>{busy ? t("saving") : t("save")}</Button>
      </div>
    </Modal>
  </div>;
}
