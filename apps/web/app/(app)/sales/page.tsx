"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Minus, Plus, Receipt, RotateCcw, Undo2 } from "lucide-react";
import { Badge, Button, cn, EmptyState, Field, formatMoney, formatNumber, Input, Modal, SearchInput, Segmented, Select, StatusDot, Table, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { api, ApiError } from "@/lib/api";
import { Pagination } from "@/lib/admin";
import { useDemo } from "@/lib/demo";
import { refundSale, useMethodLabel, salesKey, useAfterPosChange, useRegisters, type PayMethod, type SaleDetail, type SalesPage } from "@/lib/pos";
import { useSession } from "@/lib/session";
import { useSalesMsg } from "@/lib/messages/sales";

type Period = "today" | "week" | "month" | "all";
const PAGE = 20;
/** Общие помощники страницы: перевод, дата, текст ошибки, названия способов оплаты. */
function useSalesText() {
  const { t, dateLocale } = useSalesMsg();
  const label = useMethodLabel();
  return {
    t,
    errText: (e: unknown) => (e instanceof ApiError ? e.message : t("error")),
    when: (iso: string) => new Date(iso).toLocaleString(dateLocale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
    methodsText: (m: PayMethod[]) => m.map(label).join(" + ") || "—",
    label,
  };
}

function usePermission() {
  const { me } = useSession();
  return (code: string) => !!me?.membership && (me.membership.isOwner || me.membership.permissions.includes(code));
}

/** Журнал чеков: продажи и возвраты, поиск, карточка чека и оформление возврата. */
export default function SalesPage() {
  const { demo, setDemo } = useDemo();
  const can = usePermission();
  const { t, errText, when, methodsText } = useSalesText();
  const [period, setPeriod] = useState<Period>("today");
  const [type, setType] = useState<"" | "SALE" | "REFUND">("");
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  // Поиск — с небольшой задержкой, чтобы не дёргать сервер на каждую букву.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const allowed = can("pos.sale.create") || can("pos.sale.view_all");
  const params = new URLSearchParams({ period, page: String(page), limit: String(PAGE), ...(type ? { type } : {}), ...(q ? { q } : {}) });
  const list = useQuery({ queryKey: [...salesKey, params.toString()], queryFn: () => api<SalesPage>(`/pos/sales?${params}`), enabled: allowed && !demo, placeholderData: keepPreviousData });
  const d = list.data;

  if (demo) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader title={t("title")} />
        <EmptyState icon={<Receipt size={24} />} title={t("demoTitle")} action={<Button onClick={() => setDemo(false)}>{t("demoExit")}</Button>}>
          {t("demoText")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={t("title")}
        sub={d ? t("summary", { sc: formatNumber(d.summary.salesCount), s: formatMoney(d.summary.sales), rc: formatNumber(d.summary.refundsCount), r: formatMoney(d.summary.refunds) }) : undefined}
        actions={
          allowed ? (
            <Segmented
              value={period}
              onChange={(p) => {
                setPeriod(p);
                setPage(1);
              }}
              options={[
                { value: "today", label: t("today") },
                { value: "week", label: t("week") },
                { value: "month", label: t("month") },
                { value: "all", label: t("all") },
              ]}
            />
          ) : undefined
        }
      />

      {!allowed ? (
        <EmptyState icon={<Receipt size={24} />} title={t("noAccess")}>
          {t("noAccessText")}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row">
            <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} className="sm:max-w-sm" />
            <Select
              aria-label={t("type")}
              value={type}
              onChange={(e) => {
                setType(e.target.value as typeof type);
                setPage(1);
              }}
              className="sm:w-44"
            >
              <option value="">{t("allReceipts")}</option>
              <option value="SALE">{t("sales")}</option>
              <option value="REFUND">{t("refunds")}</option>
            </Select>
          </div>

          {list.error ? (
            <EmptyState icon={<Receipt size={24} />} title={t("loadFailed")} action={<Button onClick={() => void list.refetch()}>{t("retry")}</Button>}>
              {errText(list.error)}
            </EmptyState>
          ) : d && d.items.length === 0 ? (
            <EmptyState
              icon={<Receipt size={24} />}
              title={q || type ? t("notFound") : t("noReceipts")}
              action={
                <Link href="/pos" className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-base font-medium text-on-accent hover:bg-accent-hover">
                  {t("openPos")}
                </Link>
              }
            >
              {q || type ? t("notFoundText") : t("noReceiptsText")}
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-3" aria-busy={list.isFetching}>
              <div className="overflow-x-auto">
                <Table>
                  <thead>
                    <tr>
                      <Th>№</Th>
                      <Th>{t("time")}</Th>
                      <Th>{t("kind")}</Th>
                      <Th className="hidden md:table-cell">{t("cashier")}</Th>
                      <Th className="hidden sm:table-cell">{t("payment")}</Th>
                      <Th align="right">{t("sum")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {(d?.items ?? []).map((s) => (
                      <Tr key={s.id} interactive onClick={() => setOpenId(s.id)}>
                        <Td className="tnum">
                          <button type="button" className="font-medium text-ink hover:underline" onClick={() => setOpenId(s.id)}>
                            {s.number}
                          </button>
                        </Td>
                        <Td className="tnum whitespace-nowrap text-ink-2">{when(s.completedAt)}</Td>
                        <Td>
                          {s.type === "REFUND" ? (
                            <Badge tone="bad">{t("refundOf", { n: s.refundOf })}</Badge>
                          ) : s.hasRefunds ? (
                            <Badge tone="warn">{t("saleWithRefund")}</Badge>
                          ) : (
                            <span className="text-ink-2">{t("sale")}</span>
                          )}
                          {s.fiscal && s.fiscal !== "SENT" && (
                            <span className="ml-2">
                              <StatusDot tone="warn">
                                <span className="text-xs">{t("ofdWaits")}</span>
                              </StatusDot>
                            </span>
                          )}
                        </Td>
                        <Td className="hidden max-w-0 min-w-32 truncate md:table-cell">{s.cashier}</Td>
                        <Td className="hidden text-ink-2 sm:table-cell">{methodsText(s.methods)}</Td>
                        <Td num className={s.type === "REFUND" ? "text-bad" : undefined}>
                          {s.type === "REFUND" ? "−" : ""}
                          {formatMoney(s.total)}
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
              {d && d.total > PAGE && <Pagination page={page} pageSize={PAGE} total={d.total} onPage={setPage} />}
            </div>
          )}
        </>
      )}

      {openId && <SaleModal id={openId} onOpen={setOpenId} onClose={() => setOpenId(null)} canRefund={can("pos.sale.refund")} />}
    </div>
  );
}

function SaleModal({ id, onOpen, onClose, canRefund }: { id: string; onOpen: (id: string) => void; onClose: () => void; canRefund: boolean }) {
  const sale = useQuery({ queryKey: [...salesKey, "one", id], queryFn: () => api<SaleDetail>(`/pos/sales/${id}`) });
  const { t, errText, when, label } = useSalesText();
  const [refunding, setRefunding] = useState(false);
  const s = sale.data;
  const left = s ? s.items.reduce((sum, i) => sum + Math.max(i.quantity - i.refunded, 0), 0) : 0;

  useEffect(() => setRefunding(false), [id]);

  if (refunding && s) return <RefundModal sale={s} onBack={() => setRefunding(false)} onDone={(r) => onOpen(r.id)} onClose={onClose} />;

  return (
    <Modal
      open
      onClose={onClose}
      title={s ? (s.type === "REFUND" ? t("refundNo", { n: s.number }) : t("receiptNo", { n: s.number })) : t("receipt")}
      description={s ? `${when(s.completedAt)} · ${s.register}${s.shiftNumber ? t("shiftNo", { n: s.shiftNumber }) : ""} · ${s.cashier}` : undefined}
      size="md"
      footer={
        s && s.type === "SALE" && canRefund && left > 0 ? (
          <Button size="lg" block icon={<Undo2 size={18} />} onClick={() => setRefunding(true)}>
            {t("doRefund")}
          </Button>
        ) : undefined
      }
    >
      {sale.isLoading ? (
        <p className="py-8 text-center text-ink-3">{t("loading")}</p>
      ) : sale.error || !s ? (
        <p className="text-bad">{errText(sale.error)}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {s.refundOf && (
            <p className="text-base text-ink-2">
              {t("refundByReceipt")}{" "}
              <button type="button" className="font-medium text-accent-ink hover:underline" onClick={() => onOpen(s.refundOf!.id)}>
                № {s.refundOf.number}
              </button>
              {s.comment ? ` · ${s.comment}` : ""}
            </p>
          )}
          <ul className="flex flex-col">
            {s.items.map((i) => (
              <li key={i.id} className="flex items-baseline gap-3 border-b border-line py-2.5 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-base text-ink">{i.name}</span>
                  <span className="num block text-xs text-ink-3">
                    {formatMoney(i.price, { currency: false })} × {formatNumber(i.quantity)} {i.unitName}
                    {i.discountAmount > 0 && t("discountLine", { x: formatMoney(i.discountAmount) })}
                    {s.type === "SALE" && i.refunded > 0 && <span className="text-bad">{t("refundedLine", { n: formatNumber(i.refunded) })}</span>}
                  </span>
                </span>
                <span className="num text-base text-ink">{formatMoney(i.total)}</span>
              </li>
            ))}
          </ul>
          <dl className="flex flex-col gap-1 text-base">
            {s.discount > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-2">{t("discount")}</dt>
                <dd className="num text-bad">−{formatMoney(s.discount)}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between">
              <dt className="text-md font-semibold text-ink">{s.type === "REFUND" ? t("returned") : t("total")}</dt>
              <dd className="num text-xl font-semibold text-ink">{formatMoney(s.total)}</dd>
            </div>
            {s.vat > 0 && (
              <div className="flex justify-between text-xs text-ink-3">
                <dt>{t("vat")}</dt>
                <dd className="num">{formatMoney(s.vat)}</dd>
              </div>
            )}
            {s.payments.map((p) => (
              <div key={p.method} className="flex justify-between text-ink-2">
                <dt>{label(p.method)}</dt>
                <dd className="num">{formatMoney(p.amount)}</dd>
              </div>
            ))}
            {s.bonusSpent > 0 && (
              <div className="flex justify-between text-ink-2">
                <dt>{s.type === "REFUND" ? t("bonusBack") : t("byBonus")}</dt>
                <dd className="num">{formatMoney(s.bonusSpent)}</dd>
              </div>
            )}
            {s.customer && (
              <div className="flex justify-between text-ink-2">
                <dt>{t("customer")}</dt>
                <dd className="text-right">
                  {s.customer.fullName}
                  {s.bonusEarned > 0 && <span className={cn("block text-xs", s.type === "REFUND" ? "text-bad" : "text-ok")}>{t(s.type === "REFUND" ? "bonusTaken" : "bonusEarned", { n: formatNumber(s.bonusEarned / 100) })}</span>}
                </dd>
              </div>
            )}
            {s.change > 0 && (
              <div className="flex justify-between text-ink-2">
                <dt>{t("change")}</dt>
                <dd className="num">{formatMoney(s.change)}</dd>
              </div>
            )}
            <div className="flex justify-between text-ink-2">
              <dt>{t("ofd")}</dt>
              <dd className={s.fiscal?.status === "SENT" ? "code text-ink" : "text-warn"}>{s.fiscal?.status === "SENT" ? t("fp", { x: s.fiscal.fiscalSign }) : t("ofdPending")}</dd>
            </div>
          </dl>
          {s.refunds.length > 0 && (
            <div>
              <p className="mb-1 text-sm font-medium text-ink">{t("refunds")}</p>
              <ul className="flex flex-col">
                {s.refunds.map((r) => (
                  <li key={r.id} className="flex justify-between border-b border-line py-2 last:border-0">
                    <button type="button" className="text-accent-ink hover:underline" onClick={() => onOpen(r.id)}>
                      № {r.number} · {when(r.completedAt)}
                    </button>
                    <span className="num text-bad">−{formatMoney(r.total)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {s.type === "SALE" && left === 0 && s.refunds.length > 0 && <p className="text-sm text-ink-3">{t("fullyReturned")}</p>}
        </div>
      )}
    </Modal>
  );
}

function RefundModal({ sale, onBack, onDone, onClose }: { sale: SaleDetail; onBack: () => void; onDone: (r: SaleDetail) => void; onClose: () => void }) {
  const toast = useToast();
  const { t, errText, label } = useSalesText();
  const afterChange = useAfterPosChange();
  const registers = useRegisters(true);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PayMethod>(sale.payments[0]?.method ?? "CASH");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refundId] = useState(() => crypto.randomUUID());

  // Возврат оформляется в открытой смене: сначала на кассе исходного чека, иначе — на любой открытой.
  const register = useMemo(() => {
    const open = (registers.data ?? []).filter((r) => r.shift);
    return open.find((r) => r.id === sale.registerId) ?? open[0];
  }, [registers.data, sale.registerId]);

  const lines = sale.items.map((i) => ({ ...i, left: Math.max(Math.round((i.quantity - i.refunded) * 1000) / 1000, 0) })).filter((i) => i.left > 0);
  const chosen = lines.filter((i) => (qty[i.id] ?? 0) > 0);
  // Примерная сумма: точную (с округлением скидки) посчитает сервер.
  const approx = chosen.reduce((s, i) => s + Math.round((i.total * (qty[i.id] ?? 0)) / i.quantity), 0);
  const step = (id: string, d: number, max: number) => setQty((q) => ({ ...q, [id]: Math.min(Math.max((q[id] ?? 0) + d, 0), max) }));

  const submit = async () => {
    if (!register || !chosen.length || busy) return;
    setBusy(true);
    try {
      const r = await refundSale(sale.id, { id: refundId, registerId: register.id, items: chosen.map((i) => ({ saleItemId: i.id, quantity: qty[i.id]! })), method, reason: reason.trim() || undefined });
      toast({ tone: "ok", title: t("refundDone", { n: r.number }), description: `${label(method)}: ${formatMoney(r.total)}` });
      afterChange();
      onDone(r);
    } catch (e) {
      toast({ tone: "bad", title: t("refundFailed"), description: errText(e) });
      if (e instanceof ApiError && (e.code === "shift_closed" || e.code === "refund_too_much")) afterChange();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("refundTitle", { n: sale.number })}
      description={t("refundText")}
      size="md"
      footer={
        <div className="grid w-full grid-cols-2 gap-2">
          <Button size="lg" onClick={onBack}>
            {t("back")}
          </Button>
          <Button variant="primary" size="lg" disabled={!register || !chosen.length || busy} onClick={() => void submit()} icon={<RotateCcw size={18} />}>
            {busy ? t("processing") : chosen.length ? t("returnX", { x: formatMoney(approx) }) : t("return")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {registers.isLoading ? null : !register && (
          <p className="border-l-2 border-warn py-1 pl-4 text-base text-ink-2">
            {t("noShift")}{" "}
            <Link href="/pos" className="font-medium text-accent-ink hover:underline">
              {t("openShift")}
            </Link>
            .
          </p>
        )}
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setQty(Object.fromEntries(lines.map((i) => [i.id, i.left])))}>
            {t("returnAll")}
          </Button>
        </div>
        <ul className="-mt-3 flex flex-col">
          {lines.map((i) => {
            const v = qty[i.id] ?? 0;
            return (
              <li key={i.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
                <span className="min-w-0 flex-1">
                  <span className="block text-base text-ink">{i.name}</span>
                  <span className="num block text-xs text-ink-3">
                    {t("canReturn", { n: formatNumber(i.left), u: i.unitName, p: formatMoney(Math.round(i.total / i.quantity)) })}
                  </span>
                </span>
                <div className="flex shrink-0 items-center rounded-md border border-line-strong">
                  <button type="button" aria-label={t("less")} disabled={v <= 0} onClick={() => step(i.id, -1, i.left)} className="flex size-10 items-center justify-center text-ink-2 hover:bg-sunken disabled:opacity-40">
                    <Minus size={16} />
                  </button>
                  <span className={cn("num w-10 text-center text-base", v ? "text-ink" : "text-ink-3")}>{formatNumber(v)}</span>
                  <button type="button" aria-label={t("more")} disabled={v >= i.left} onClick={() => step(i.id, 1, i.left)} className="flex size-10 items-center justify-center text-ink-2 hover:bg-sunken disabled:opacity-40">
                    <Plus size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <Field label={t("howMoney")}>
          <Segmented
            block
            value={method}
            onChange={setMethod}
            options={[
              { value: "CASH", label: label("CASH") },
              { value: "CARD", label: label("CARD") },
              { value: "KASPI_QR", label: "Kaspi" },
            ]}
          />
        </Field>
        <Field label={t("reason")} optional>
          <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder={t("reasonPh")} />
        </Field>
        {register && <p className="text-sm text-ink-3">{t("via", { r: register.name, n: register.shift!.number })}</p>}
      </div>
    </Modal>
  );
}
