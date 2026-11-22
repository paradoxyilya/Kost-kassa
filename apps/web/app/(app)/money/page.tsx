"use client";

import { useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, Banknote, Landmark, Plus, Smartphone, Wallet } from "lucide-react";
import { moneyAccountSchema, moneyCategorySchema, moneyOperationSchema } from "@kassa/shared";
import { Button, cn, EmptyState, Field, formatMoney, Input, Modal, Segmented, Select, Skeleton, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader, Section } from "@/components/app-shell";
import { Pagination } from "@/lib/admin";
import { api, ApiError } from "@/lib/api";
import { useDemo } from "@/lib/demo";
import { parseTenge } from "@/lib/pos";
import { useSession } from "@/lib/session";
import { useAccMsg } from "@/lib/messages/accounting";

type Account = { id: string; name: string; type: "BANK" | "CASH" | "EWALLET"; balance: number };
type Category = { id: string; name: string; direction: string };
type Row = { id: string; occurredAt: string; type: OpType; amount: number; account: { name: string }; toAccount: { name: string } | null; category: { name: string } | null; comment: string | null };
type Flow = { month: string; income: number; expense: number; net: number };
const TYPES = ["INCOME", "EXPENSE", "TRANSFER"] as const;
type OpType = (typeof TYPES)[number];
const PAGE = 25;

const ACCOUNT_ICON = { BANK: Landmark, CASH: Banknote, EWALLET: Smartphone } as const;
const OP_ICON = { INCOME: ArrowDownLeft, EXPENSE: ArrowUpRight, TRANSFER: ArrowRightLeft } as const;
const OP_TONE = { INCOME: "text-ok", EXPENSE: "text-bad", TRANSFER: "text-ink-2" } as const;

export default function MoneyPage() {
  const { can } = useSession();
  const { demo } = useDemo();
  const { t, dateLocale } = useAccMsg();
  const enabled = !demo && can("money.view");
  const [accountId, setAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<"operation" | "account" | "category" | null>(null);
  const label = (v: OpType) => t(`money.${v}`);

  const accounts = useQuery({ queryKey: ["money", "accounts"], queryFn: () => api<Account[]>("/money/accounts"), enabled });
  const categories = useQuery({ queryKey: ["money", "categories"], queryFn: () => api<Category[]>("/money/categories"), enabled });
  const params = new URLSearchParams({ page: String(page), ...(accountId ? { accountId } : {}), ...(categoryId ? { categoryId } : {}), ...(type ? { type } : {}), ...(from ? { from: new Date(from).toISOString() } : {}), ...(to ? { to: new Date(new Date(to).getTime() + 86400000).toISOString() } : {}) });
  const list = useQuery({ queryKey: ["money", "list", params.toString()], queryFn: () => api<{ total: number; items: Row[] }>(`/money/transactions?${params}`), enabled, placeholderData: keepPreviousData });
  const flow = useQuery({ queryKey: ["money", "flow", params.toString()], queryFn: () => api<Flow[]>(`/money/cashflow?${params}`), enabled });
  const filter = <T,>(set: (v: T) => void) => (v: T) => (set(v), setPage(1));

  if (!enabled)
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("money.title")} />
        <EmptyState icon={<Wallet size={24} />} title={demo ? t("money.demoTitle") : t("noAccess")}>
          {demo ? t("money.demo") : t("money.noRight")}
        </EmptyState>
      </div>
    );

  const total = accounts.data?.reduce((s, a) => s + a.balance, 0) ?? 0;
  const maxFlow = Math.max(1, ...(flow.data ?? []).map((f) => Math.max(f.income, f.expense)));
  const amount = (r: Row) => (
    <span className={cn("num", OP_TONE[r.type])}>
      {r.type === "INCOME" ? "+" : r.type === "EXPENSE" ? "−" : ""}
      {formatMoney(r.amount)}
    </span>
  );
  const accountText = (r: Row) => `${r.account.name}${r.toAccount ? ` → ${r.toAccount.name}` : ""}`;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <PageHeader
        title={t("money.title")}
        sub={t("money.sub")}
        actions={
          can("money.manage") ? (
            <>
              <Button variant="ghost" onClick={() => setForm("category")}>
                {t("money.newCategory")}
              </Button>
              <Button onClick={() => setForm("account")}>{t("money.newAccount")}</Button>
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setForm("operation")}>
                {t("money.operation")}
              </Button>
            </>
          ) : undefined
        }
      />

      {/* счета */}
      <Section title={t("money.accounts")} aside={accounts.data ? <span className="text-sm text-ink-2">{t("money.totalBalance")}: <span className="num font-medium text-ink">{formatMoney(total)}</span></span> : undefined}>
        {accounts.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.data?.map((a) => {
              const Icon = ACCOUNT_ICON[a.type] ?? Wallet;
              const on = accountId === a.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => filter(setAccountId)(on ? "" : a.id)}
                  className={cn("flex items-start gap-3 rounded-md border p-4 text-left transition-colors", on ? "border-accent-ink bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}
                >
                  <span className="mt-0.5 text-ink-3">
                    <Icon size={20} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink-2">{a.name}</span>
                    <span className={cn("num mt-1 block text-lg font-semibold", a.balance < 0 ? "text-bad" : "text-ink")}>{formatMoney(a.balance)}</span>
                    <span className="block text-xs text-ink-3">{t(`money.${a.type}`)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </Section>

      {/* операции */}
      <Section title={t("money.ops")}>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Select aria-label={t("money.category")} className="w-full sm:w-48" value={categoryId} onChange={(e) => filter(setCategoryId)(e.target.value)}>
            <option value="">{t("money.allCategories")}</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Select aria-label={t("money.type")} className="w-full sm:w-44" value={type} onChange={(e) => filter(setType)(e.target.value)}>
            <option value="">{t("money.allOps")}</option>
            {TYPES.map((v) => (
              <option key={v} value={v}>
                {label(v)}
              </option>
            ))}
          </Select>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <Input aria-label={t("from")} type="date" className="sm:w-40" value={from} onChange={(e) => filter(setFrom)(e.target.value)} />
            <span className="text-ink-3">—</span>
            <Input aria-label={t("to")} type="date" className="sm:w-40" value={to} onChange={(e) => filter(setTo)(e.target.value)} />
          </div>
        </div>

        {list.isLoading ? (
          <div className="flex flex-col gap-3">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : list.error ? (
          <EmptyState title={t("money.loadFailed")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
            {list.error instanceof ApiError ? list.error.message : ""}
          </EmptyState>
        ) : !list.data?.items.length ? (
          <EmptyState icon={<Wallet size={24} />} title={t("money.empty")}>
            {t("money.emptyText")}
          </EmptyState>
        ) : (
          <>
            <div className="hidden md:block">
              <Table>
                <thead>
                  <tr>
                    <Th>{t("date")}</Th>
                    <Th>{t("money.operation")}</Th>
                    <Th>{t("money.account")}</Th>
                    <Th>{t("money.catComment")}</Th>
                    <Th align="right">{t("sum")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((r) => {
                    const Icon = OP_ICON[r.type];
                    return (
                      <Tr key={r.id}>
                        <Td className="tnum whitespace-nowrap text-ink-2">{new Date(r.occurredAt).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Td>
                        <Td>
                          <span className={cn("inline-flex items-center gap-1.5", OP_TONE[r.type])}>
                            <Icon size={14} /> {label(r.type)}
                          </span>
                        </Td>
                        <Td className="text-ink-2">{accountText(r)}</Td>
                        <Td className="max-w-0 min-w-48">
                          <span className="block truncate text-ink">{r.category?.name ?? "—"}</span>
                          {r.comment && <span className="block truncate text-xs text-ink-3">{r.comment}</span>}
                        </Td>
                        <Td num>{amount(r)}</Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </div>
            <ul className="flex flex-col border-t border-line md:hidden">
              {list.data.items.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 border-b border-line py-3">
                  <span className="min-w-0">
                    <span className="block truncate text-base text-ink">{r.category?.name ?? label(r.type)}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {accountText(r)} · {new Date(r.occurredAt).toLocaleDateString(dateLocale, { day: "numeric", month: "short" })}
                    </span>
                    {r.comment && <span className="block truncate text-xs text-ink-3">{r.comment}</span>}
                  </span>
                  <span className="shrink-0 text-base">{amount(r)}</span>
                </li>
              ))}
            </ul>
            {list.data.total > PAGE && (
              <div className="mt-4">
                <Pagination page={page} pageSize={PAGE} total={list.data.total} onPage={setPage} />
              </div>
            )}
          </>
        )}
      </Section>

      {/* ддс по месяцам */}
      {!!flow.data?.length && (
        <Section title={t("money.flow")}>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>{t("money.month")}</Th>
                  <Th align="right">{t("money.INCOME")}</Th>
                  <Th align="right">{t("money.EXPENSE")}</Th>
                  <Th align="right">{t("money.net")}</Th>
                  <Th className="w-1/3" />
                </tr>
              </thead>
              <tbody>
                {flow.data.map((f) => (
                  <Tr key={f.month}>
                    <Td className="tnum">{f.month}</Td>
                    <Td num className="text-ok">{formatMoney(f.income)}</Td>
                    <Td num className="text-bad">{formatMoney(f.expense)}</Td>
                    <Td num className={cn("font-medium", f.net < 0 && "text-bad")}>{formatMoney(f.net)}</Td>
                    <Td>
                      <span className="flex flex-col gap-1">
                        <span className="h-1.5 rounded-full bg-ok" style={{ width: `${(f.income / maxFlow) * 100}%` }} />
                        <span className="h-1.5 rounded-full bg-bad" style={{ width: `${(f.expense / maxFlow) * 100}%` }} />
                      </span>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
          <ul className="flex flex-col border-t border-line md:hidden">
            {flow.data.map((f) => (
              <li key={f.month} className="flex flex-col gap-1.5 border-b border-line py-3">
                <span className="flex justify-between text-base">
                  <span className="tnum text-ink">{f.month}</span>
                  <span className={cn("num font-medium", f.net < 0 ? "text-bad" : "text-ink")}>{formatMoney(f.net)}</span>
                </span>
                <span className="flex justify-between text-xs">
                  <span className="num text-ok">+{formatMoney(f.income)}</span>
                  <span className="num text-bad">−{formatMoney(f.expense)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {form && <MoneyForm kind={form} accounts={accounts.data ?? []} categories={categories.data ?? []} onClose={() => setForm(null)} />}
    </div>
  );
}

function MoneyForm({ kind, accounts, categories, onClose }: { kind: "operation" | "account" | "category"; accounts: Account[]; categories: Category[]; onClose: () => void }) {
  const { t } = useAccMsg();
  const qc = useQueryClient();
  const toast = useToast();
  const branches = useQuery({ queryKey: ["branches"], queryFn: () => api<{ id: string; name: string }[]>("/branches"), enabled: kind === "account" });
  const [request] = useState({ id: crypto.randomUUID(), occurredAt: new Date().toISOString() });
  const [operation, setOperation] = useState<OpType>("INCOME");
  const [source, setSource] = useState(accounts[0]?.id ?? "");
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [comment, setComment] = useState("");
  const [name, setName] = useState("");
  const [accountType, setAccountType] = useState("BANK");
  const [branch, setBranch] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dirOptions = TYPES.filter((v) => kind === "operation" || v !== "TRANSFER").map((v) => ({ value: v, label: t(`money.${v}`) }));

  const save = async () => {
    setError("");
    const parsed =
      kind === "operation"
        ? moneyOperationSchema.safeParse({ ...request, type: operation, accountId: source, toAccountId: target || undefined, categoryId: category || undefined, amount: parseTenge(amount), comment })
        : kind === "account"
          ? moneyAccountSchema.safeParse({ name, type: accountType, branchId: branch || undefined })
          : moneyCategorySchema.safeParse({ name, direction: operation === "EXPENSE" ? "EXPENSE" : "INCOME" });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    try {
      await api(`/money/${kind === "operation" ? "transactions" : kind === "account" ? "accounts" : "categories"}`, { body: parsed.data });
      await qc.invalidateQueries({ queryKey: ["money"] });
      toast({ tone: "ok", title: t("saved") });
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
      title={kind === "operation" ? t("money.opTitle") : kind === "account" ? t("money.newAccount") : t("money.newCategory")}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? t("saving") : t("save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {kind !== "account" && (
          <Field label={t("money.direction")}>
            <Segmented
              block
              value={operation}
              onChange={(v) => {
                setOperation(v);
                setCategory("");
              }}
              options={dirOptions}
            />
          </Field>
        )}
        {kind !== "operation" && (
          <Field label={t("money.name")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </Field>
        )}
        {kind === "account" && (
          <>
            <Field label={t("money.accountType")}>
              <Select value={accountType} onChange={(e) => setAccountType(e.target.value)}>
                <option value="BANK">{t("money.BANK")}</option>
                <option value="CASH">{t("money.CASH")}</option>
                <option value="EWALLET">{t("money.EWALLET")}</option>
              </Select>
            </Field>
            <Field label={t("branch")}>
              <Select value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="">{t("money.common")}</option>
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        {kind === "operation" && (
          <>
            <Field label={t("money.amount")}>
              <Input numeric inputMode="decimal" className="h-12 text-lg" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} placeholder="0" autoFocus />
            </Field>
            <Field label={operation === "TRANSFER" ? t("money.fromTo") : t("money.account")}>
              <Select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">{t("money.pickAccount")}</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {formatMoney(a.balance)}
                  </option>
                ))}
              </Select>
            </Field>
            {operation === "TRANSFER" ? (
              <Field label={t("money.toAccount")}>
                <Select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">{t("money.pickOther")}</option>
                  {accounts
                    .filter((a) => a.id !== source)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </Select>
              </Field>
            ) : (
              <Field label={t("money.category")}>
                <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="">{t("money.pickCategory")}</option>
                  {categories
                    .filter((c) => c.direction === operation)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
            <Field label={t("money.comment")} optional>
              <Input value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
          </>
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
