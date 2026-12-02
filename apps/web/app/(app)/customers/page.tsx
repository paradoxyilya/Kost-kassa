"use client";

import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Gift, Plus, Settings2, Trash2, Users } from "lucide-react";
import { customerSchema } from "@kassa/shared";
import {
  Badge,
  Button,
  cn,
  EmptyState,
  Field,
  formatMoney,
  formatNumber,
  Input,
  Modal,
  SearchInput,
  Select,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  useToast, DetailSkeleton } from "@kassa/ui";
import { CallsList, CampaignsPanel } from "@/components/customer-extras";
import { useIntMsg } from "@/lib/messages/integrations";
import { PageHeader } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { Pagination } from "@/lib/admin";
import { UrlParams } from "@/lib/url-params";
import { useDemo } from "@/lib/demo";
import { useSession } from "@/lib/session";
import { useCustMsg } from "@/lib/messages/customers";

interface CustomerRow {
  id: string;
  type: "PERSON" | "COMPANY";
  fullName: string;
  phone: string | null;
  email: string | null;
  cardNumber: string | null;
  discountBp: number;
  bonusBalance: number;
  totalSpent: number;
  purchasesCount: number;
  lastPurchaseAt: string | null;
}
interface CustomerDetail extends CustomerRow {
  bin: string | null;
  birthday: string | null;
  marketingConsent: boolean;
  note: string | null;
  createdAt: string;
  sales: {
    id: string;
    number: string;
    type: "SALE" | "REFUND";
    total: number;
    bonusSpent: number;
    bonusEarned: number;
    completedAt: string;
  }[];
  bonuses: {
    id: string;
    type: "EARN" | "SPEND" | "ADJUST" | "EXPIRE";
    amount: number;
    comment: string | null;
    at: string;
    sale: string | null;
  }[];
}
type Settings = { bonusEarnBp: number; bonusMaxSpendBp: number };

const KEY = ["customers"] as const;
const PAGE = 20;
const bonuses = (tiyn: number) => formatNumber(tiyn / 100);
// перевод, дата, проценты и ошибка на языке интерфейса
function useCT() {
  const { t, locale, dateLocale } = useCustMsg();
  return {
    t,
    dateLocale,
    errText: (e: unknown) => (e instanceof ApiError ? e.message : t("error")),
    day: (iso: string | null) =>
      iso
        ? new Date(iso).toLocaleDateString(dateLocale, {
            day: "numeric",
            month: "short",
            year: "numeric",
          })
        : "—",
    pct: (bp: number) => `${(bp / 100).toLocaleString(dateLocale)} %`,
    locale,
  };
}

export default function CustomersPage() {
  const { can } = useSession();
  const { demo } = useDemo();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"recent" | "spent" | "name" | "bonus">(
    "recent",
  );
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ customer?: CustomerDetail } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [view, setView] = useState<"list" | "campaigns" | "calls">("list");
  const { t, errText, day, pct } = useCT();
  const im = useIntMsg();

  useEffect(() => {
    const timer = setTimeout(() => (setQ(query.trim()), setPage(1)), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const params = new URLSearchParams({
    sort,
    page: String(page),
    limit: String(PAGE),
    ...(q ? { q } : {}),
  });
  const list = useQuery({
    queryKey: [...KEY, "list", params.toString()],
    queryFn: () =>
      api<{ total: number; items: CustomerRow[]; bonus: Settings }>(
        `/customers?${params}`,
      ),
    enabled: can("crm.customer.view") && !demo,
    placeholderData: keepPreviousData,
  });
  const d = list.data;

  if (!can("crm.customer.view") || demo) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} />
        <EmptyState
          icon={<Users size={24} />}
          title={demo ? t("demoTitle") : t("noAccess")}
        >
          {demo ? t("demoText") : t("noRight")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <UrlParams
        onChange={(p) => {
          const o = p.get("open");
          if (o) {
            setView("list");
            setOpenId(o);
            window.history.replaceState(window.history.state, "", "/customers");
          }
        }}
      />
      <PageHeader
        title={t("title")}
        sub={
          d
            ? d.bonus.bonusEarnBp
              ? t("subOn", {
                  e: pct(d.bonus.bonusEarnBp),
                  m: pct(d.bonus.bonusMaxSpendBp),
                })
              : t("subOff")
            : undefined
        }
        actions={
          <>
            <Button
              icon={<Settings2 size={16} />}
              onClick={() => setSettingsOpen(true)}
            >
              {t("program")}
            </Button>
            {can("crm.customer.manage") && (
              <Button
                variant="primary"
                icon={<Plus size={16} />}
                onClick={() => setForm({})}
              >
                {t("customer")}
              </Button>
            )}
          </>
        }
      />
      <Tabs
        value={view}
        onChange={setView}
        items={[
          { value: "list" as const, label: t("title") },
          ...(can("crm.campaign.manage")
            ? [{ value: "campaigns" as const, label: im.t("campTab") }]
            : []),
          { value: "calls" as const, label: im.t("callsTab") },
        ]}
      />
      {view === "campaigns" && <CampaignsPanel />}
      {view === "calls" && <CallsList />}
      {view === "list" && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row">
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("search")}
              className="sm:max-w-sm"
            />
            <Select
              aria-label={t("sort")}
              value={sort}
              onChange={(e) => (
                setSort(e.target.value as typeof sort),
                setPage(1)
              )}
              className="sm:w-56"
            >
              <option value="recent">{t("s.recent")}</option>
              <option value="spent">{t("s.spent")}</option>
              <option value="bonus">{t("s.bonus")}</option>
              <option value="name">{t("s.name")}</option>
            </Select>
          </div>

          {list.error ? (
            <EmptyState
              title={t("loadFailed")}
              action={
                <Button onClick={() => void list.refetch()}>
                  {t("retry")}
                </Button>
              }
            >
              {errText(list.error)}
            </EmptyState>
          ) : d && d.items.length === 0 ? (
            <EmptyState
              icon={<Users size={24} />}
              title={q ? t("nobody") : t("none")}
              action={
                !q && can("crm.customer.manage") ? (
                  <Button variant="primary" onClick={() => setForm({})}>
                    {t("addCustomer")}
                  </Button>
                ) : undefined
              }
            >
              {q ? t("nobodyText") : t("noneText")}
            </EmptyState>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <thead>
                    <tr>
                      <Th>{t("customer")}</Th>
                      <Th className="hidden sm:table-cell">{t("phone")}</Th>
                      <Th align="right">{t("bonuses")}</Th>
                      <Th align="right" className="hidden md:table-cell">
                        {t("purchases")}
                      </Th>
                      <Th align="right">{t("spent")}</Th>
                      <Th className="hidden lg:table-cell">{t("last")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d?.items ?? []).map((c) => (
                      <Tr
                        key={c.id}
                        interactive
                        onClick={() => setOpenId(c.id)}
                      >
                        <Td className="max-w-0 min-w-40">
                          <span className="block truncate font-medium text-ink">
                            {c.fullName}
                          </span>
                          {(c.discountBp > 0 || c.type === "COMPANY") && (
                            <span className="text-xs text-ink-3">
                              {c.type === "COMPANY" ? t("company") : ""}
                              {c.discountBp > 0
                                ? `${c.type === "COMPANY" ? " · " : ""}${t("discountX", { x: pct(c.discountBp) })}`
                                : ""}
                            </span>
                          )}
                        </Td>
                        <Td className="tnum hidden text-ink-2 sm:table-cell">
                          {c.phone ?? "—"}
                        </Td>
                        <Td num>{bonuses(c.bonusBalance)}</Td>
                        <Td num className="hidden text-ink-2 md:table-cell">
                          {c.purchasesCount}
                        </Td>
                        <Td num>{formatMoney(c.totalSpent)}</Td>
                        <Td className="hidden text-ink-2 lg:table-cell">
                          {day(c.lastPurchaseAt)}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              {d && d.total > PAGE && (
                <Pagination
                  page={page}
                  pageSize={PAGE}
                  total={d.total}
                  onPage={setPage}
                />
              )}
            </>
          )}
        </>
      )}

      {openId && (
        <CustomerModal
          id={openId}
          onClose={() => setOpenId(null)}
          onEdit={(c) => setForm({ customer: c })}
        />
      )}
      {form && (
        <CustomerForm
          customer={form.customer}
          onClose={() => setForm(null)}
          onSaved={(id) => (setForm(null), setOpenId(id))}
        />
      )}
      {settingsOpen && d && (
        <BonusSettings
          value={d.bonus}
          canEdit={can("settings.organization.manage")}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}

function CustomerModal({
  id,
  onClose,
  onEdit,
}: {
  id: string;
  onClose: () => void;
  onEdit: (c: CustomerDetail) => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const { can } = useSession();
  const q = useQuery({
    queryKey: [...KEY, "one", id],
    queryFn: () => api<CustomerDetail>(`/customers/${id}`),
  });
  const [adjust, setAdjust] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { t, errText, day, pct, dateLocale } = useCT();
  const c = q.data;

  const remove = async () => {
    try {
      await api(`/customers/${id}`, { method: "DELETE" });
      toast({ tone: "ok", title: t("deleted") });
      void qc.invalidateQueries({ queryKey: KEY });
      onClose();
    } catch (e) {
      toast({ tone: "bad", title: t("notDeleted"), description: errText(e) });
    }
  };

  if (c && adjust)
    return <BonusAdjust customer={c} onClose={() => setAdjust(false)} />;

  return (
    <Modal
      open
      onClose={onClose}
      side
      title={c?.fullName ?? t("customer")}
      description={
        c
          ? [
              c.phone,
              c.cardNumber && t("cardX", { x: c.cardNumber }),
              c.discountBp ? t("discountX", { x: pct(c.discountBp) }) : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined
          : undefined
      }
      footer={
        c && can("crm.customer.manage") ? (
          confirmDelete ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-base text-ink">{t("deleteQ")}</span>
              <span className="flex shrink-0 gap-2">
                <Button onClick={() => setConfirmDelete(false)}>
                  {t("no")}
                </Button>
                <Button variant="danger" onClick={() => void remove()}>
                  {t("del")}
                </Button>
              </span>
            </div>
          ) : (
            <>
              <Button
                variant="ghost"
                className="mr-auto text-bad"
                icon={<Trash2 size={16} />}
                onClick={() => setConfirmDelete(true)}
              >
                {t("del")}
              </Button>
              {can("settings.organization.manage") && (
                <Button
                  icon={<Gift size={16} />}
                  onClick={() => setAdjust(true)}
                >
                  {t("bonusBtn")}
                </Button>
              )}
              <Button variant="primary" onClick={() => onEdit(c)}>
                {t("edit")}
              </Button>
            </>
          )
        ) : (
          <Button onClick={onClose}>{t("close")}</Button>
        )
      }
    >
      {!c ? (
        q.error ? <p className="py-8 text-center text-bad">{errText(q.error)}</p> : <DetailSkeleton />
      ) : (
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-3 border-y border-line py-4">
            {[
              [t("bonusCount"), bonuses(c.bonusBalance)],
              [t("purchases"), formatNumber(c.purchasesCount)],
              [t("spent"), formatMoney(c.totalSpent)],
            ].map(([k, v], i) => (
              <div key={k} className={cn(i > 0 && "border-l border-line pl-4")}>
                <p className="text-xs text-ink-3">{k}</p>
                <p className="num mt-1 text-md font-medium text-ink">{v}</p>
              </div>
            ))}
          </div>
          {(c.email || c.birthday || c.bin || c.note) && (
            <dl className="flex flex-col">
              {[
                [t("email"), c.email],
                [
                  t("birthday"),
                  c.birthday
                    ? new Date(c.birthday).toLocaleDateString(dateLocale, {
                        day: "numeric",
                        month: "long",
                      })
                    : null,
                ],
                [t("binIin"), c.bin],
                [t("note"), c.note],
              ]
                .filter(([, v]) => v)
                .map(([k, v]) => (
                  <div
                    key={k}
                    className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0"
                  >
                    <dt className="text-ink-2">{k}</dt>
                    <dd className="text-right text-ink">{v}</dd>
                  </div>
                ))}
            </dl>
          )}
          <div>
            <h3 className="mb-1 text-sm font-semibold text-ink">
              {t("purchasesH")}
            </h3>
            {c.sales.length === 0 ? (
              <p className="text-sm text-ink-3">{t("noPurchases")}</p>
            ) : (
              <ul className="flex flex-col">
                {c.sales.map((s) => (
                  <li
                    key={s.id}
                    className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0"
                  >
                    <span className="text-ink-2">
                      {s.type === "REFUND" ? t("refund") : t("receipt")} №{" "}
                      {s.number} · {day(s.completedAt)}
                    </span>
                    <span
                      className={cn(
                        "num",
                        s.type === "REFUND" ? "text-bad" : "text-ink",
                      )}
                    >
                      {s.type === "REFUND" ? "−" : ""}
                      {formatMoney(s.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <CallsList customerId={c.id} compact />
          <div>
            <h3 className="mb-1 text-sm font-semibold text-ink">
              {t("bonusHistory")}
            </h3>
            {c.bonuses.length === 0 ? (
              <p className="text-sm text-ink-3">{t("noBonusMoves")}</p>
            ) : (
              <ul className="flex flex-col">
                {c.bonuses.map((b) => (
                  <li
                    key={b.id}
                    className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0"
                  >
                    <span className="min-w-0 text-ink-2">
                      {day(b.at)}
                      <span className="block truncate text-xs text-ink-3">
                        {b.comment}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "num shrink-0",
                        b.amount > 0 ? "text-ok" : "text-bad",
                      )}
                    >
                      {b.amount > 0 ? "+" : "−"}
                      {bonuses(Math.abs(b.amount))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}

function BonusAdjust({
  customer,
  onClose,
}: {
  customer: CustomerDetail;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [sign, setSign] = useState<"+" | "-">("+");
  const [amount, setAmount] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { t, errText } = useCT();

  const submit = async () => {
    setError(null);
    const v = Number(amount.replace(/\s/g, ""));
    if (!Number.isInteger(v) || v <= 0) return setError(t("needInt"));
    if (comment.trim().length < 3) return setError(t("needReason"));
    setBusy(true);
    try {
      await api(`/customers/${customer.id}/bonus`, {
        body: {
          amount: (sign === "+" ? 1 : -1) * v * 100,
          comment: comment.trim(),
        },
      });
      toast({
        tone: "ok",
        title: sign === "+" ? t("earnedX", { n: v }) : t("spentX", { n: v }),
        description: customer.fullName,
      });
      void qc.invalidateQueries({ queryKey: KEY });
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
      title={t("manual")}
      description={t("onAccount", {
        name: customer.fullName,
        n: bonuses(customer.bonusBalance),
      })}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void submit()}
          >
            {sign === "+" ? t("earn") : t("spend")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-2">
          {(["+", "-"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSign(s)}
              className={cn(
                "h-11 rounded-md border text-base font-medium",
                sign === s
                  ? "border-accent-ink bg-accent-soft text-accent-ink"
                  : "border-line-strong text-ink-2 hover:bg-sunken",
              )}
            >
              {s === "+" ? t("earn") : t("spend")}
            </button>
          ))}
        </div>
        <Field label={t("howMany")} error={error ?? undefined}>
          <Input
            numeric
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
            placeholder="500"
            autoFocus
          />
        </Field>
        <Field label={t("reason")}>
          <Input
            value={comment}
            maxLength={200}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("reasonPh")}
          />
        </Field>
      </div>
    </Modal>
  );
}

function BonusSettings({
  value,
  canEdit,
  onClose,
}: {
  value: Settings;
  canEdit: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [earn, setEarn] = useState(String(value.bonusEarnBp / 100));
  const [max, setMax] = useState(String(value.bonusMaxSpendBp / 100));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const num = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
  const { t, errText } = useCT();

  const submit = async () => {
    setError(null);
    const e = num(earn);
    const m = num(max);
    if (!Number.isFinite(e) || e < 0 || e > 5000)
      return setError(t("earnRange"));
    if (!Number.isFinite(m) || m < 0 || m > 9900)
      return setError(t("maxRange"));
    setBusy(true);
    try {
      await api("/customers/bonus-settings", {
        method: "PUT",
        body: { bonusEarnBp: e, bonusMaxSpendBp: m },
      });
      toast({ tone: "ok", title: e ? t("programSaved") : t("programOff") });
      void qc.invalidateQueries({ queryKey: KEY });
      onClose();
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  const e = num(earn);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t("program")}
      description={t("programDesc")}
      footer={
        canEdit ? (
          <>
            <Button onClick={onClose}>{t("cancel")}</Button>
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => void submit()}
            >
              {t("save")}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>{t("close")}</Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t("earnPct")} hint={t("earnHint")}>
          <Input
            numeric
            inputMode="decimal"
            value={earn}
            disabled={!canEdit}
            onChange={(ev) => setEarn(ev.target.value.replace(/[^\d.,]/g, ""))}
          />
        </Field>
        <Field label={t("maxPct")}>
          <Input
            numeric
            inputMode="decimal"
            value={max}
            disabled={!canEdit}
            onChange={(ev) => setMax(ev.target.value.replace(/[^\d.,]/g, ""))}
          />
        </Field>
        {Number.isFinite(e) && e > 0 && (
          <p className="text-sm text-ink-2">
            {t("example")}{" "}
            <Badge tone="ok">
              {t("bonusesN", {
                n: formatNumber(Math.floor((1_000_000 * e) / 10_000 / 100)),
              })}
            </Badge>
          </p>
        )}
        {!canEdit && <p className="text-sm text-ink-3">{t("whoCan")}</p>}
        {error && <p className="text-base text-bad">{error}</p>}
      </div>
    </Modal>
  );
}

function CustomerForm({
  customer,
  onClose,
  onSaved,
}: {
  customer?: CustomerDetail;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [f, setF] = useState({
    type: customer?.type ?? "PERSON",
    fullName: customer?.fullName ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    cardNumber: customer?.cardNumber ?? "",
    birthday: customer?.birthday ?? "",
    bin: customer?.bin ?? "",
    discount: customer?.discountBp ? String(customer.discountBp / 100) : "",
    note: customer?.note ?? "",
    marketingConsent: customer?.marketingConsent ?? false,
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const { t } = useCT();
  const set = (k: keyof typeof f, v: string | boolean) => (
    setF((s) => ({ ...s, [k]: v })),
    setErrors((e) => ({
      ...e,
      [k === "discount" ? "discountBp" : k]: undefined,
      _: undefined,
    }))
  );
  const orNull = (v: string) => v.trim() || null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = customerSchema.safeParse({
      type: f.type,
      fullName: f.fullName,
      phone: orNull(f.phone),
      email: orNull(f.email),
      cardNumber: orNull(f.cardNumber),
      birthday: orNull(f.birthday),
      bin: orNull(f.bin),
      discountBp: f.discount
        ? Math.round(Number(f.discount.replace(",", ".")) * 100)
        : 0,
      note: orNull(f.note),
      marketingConsent: f.marketingConsent,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues)
        next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    setBusy(true);
    try {
      const res = customer
        ? await api<CustomerDetail>(`/customers/${customer.id}`, {
            method: "PATCH",
            body: parsed.data,
          })
        : await api<CustomerDetail>("/customers", { body: parsed.data });
      toast({
        tone: "ok",
        title: customer ? t("saved") : t("added"),
        description: res.fullName,
      });
      void qc.invalidateQueries({ queryKey: KEY });
      onSaved(res.id);
    } catch (err) {
      if (err instanceof ApiError)
        setErrors({
          ...err.fields,
          _: Object.keys(err.fields).length ? undefined : err.message,
        });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      side
      title={customer ? t("editTitle") : t("newTitle")}
      footer={
        <>
          <Button onClick={onClose}>{t("cancel")}</Button>
          <Button
            variant="primary"
            type="submit"
            form="customer-form"
            disabled={busy}
          >
            {busy ? t("saving") : customer ? t("save") : t("add")}
          </Button>
        </>
      }
    >
      <form
        id="customer-form"
        noValidate
        onSubmit={(e) => void submit(e)}
        className="flex flex-col gap-4"
      >
        <div className="grid grid-cols-2 gap-2">
          {(["PERSON", "COMPANY"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              onClick={() => set("type", kind)}
              className={cn(
                "h-10 rounded-md border text-base",
                f.type === kind
                  ? "border-accent-ink bg-accent-soft font-medium text-accent-ink"
                  : "border-line-strong text-ink-2 hover:bg-sunken",
              )}
            >
              {kind === "PERSON" ? t("person") : t("companyBtn")}
            </button>
          ))}
        </div>
        <Field
          label={f.type === "COMPANY" ? t("name") : t("firstName")}
          error={errors.fullName}
        >
          <Input
            value={f.fullName}
            invalid={!!errors.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            placeholder={f.type === "COMPANY" ? t("companyPh") : t("personPh")}
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("phone")} optional error={errors.phone}>
            <Input
              inputMode="tel"
              value={f.phone}
              invalid={!!errors.phone}
              onChange={(e) => set("phone", e.target.value)}
              placeholder="+7 700 000 00 00"
            />
          </Field>
          <Field label={t("card")} optional error={errors.cardNumber}>
            <Input
              className="code"
              value={f.cardNumber}
              invalid={!!errors.cardNumber}
              onChange={(e) => set("cardNumber", e.target.value)}
              placeholder={t("cardPh")}
            />
          </Field>
          <Field label={t("email")} optional error={errors.email}>
            <Input
              inputMode="email"
              value={f.email}
              invalid={!!errors.email}
              onChange={(e) => set("email", e.target.value)}
            />
          </Field>
          <Field
            label={t("discount")}
            optional
            error={errors.discountBp}
            hint={t("discountHint")}
          >
            <Input
              numeric
              inputMode="decimal"
              value={f.discount}
              invalid={!!errors.discountBp}
              onChange={(e) =>
                set("discount", e.target.value.replace(/[^\d.,]/g, ""))
              }
              placeholder="0"
            />
          </Field>
          {f.type === "PERSON" ? (
            <Field label={t("birthday")} optional error={errors.birthday}>
              <Input
                type="date"
                value={f.birthday}
                onChange={(e) => set("birthday", e.target.value)}
              />
            </Field>
          ) : (
            <Field label={t("bin")} optional error={errors.bin}>
              <Input
                inputMode="numeric"
                className="code"
                value={f.bin}
                invalid={!!errors.bin}
                onChange={(e) => set("bin", e.target.value)}
              />
            </Field>
          )}
        </div>
        <Field label={t("note")} optional>
          <Input
            value={f.note}
            maxLength={1000}
            onChange={(e) => set("note", e.target.value)}
            placeholder={t("notePh")}
          />
        </Field>
        <label className="flex items-center gap-3 text-base text-ink-2">
          <input
            type="checkbox"
            className="size-4"
            checked={f.marketingConsent}
            onChange={(e) => set("marketingConsent", e.target.checked)}
          />
          {t("consent")}
        </label>
        {errors._ && <p className="text-base text-bad">{errors._}</p>}
      </form>
    </Modal>
  );
}
