import { useRef, useState } from "react";
import { View } from "react-native";
import * as Crypto from "expo-crypto";
import { refundSchema, type RefundInput } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useDraft, useResource } from "../../src/hooks";
import { Btn, Busy, Card, Chips, Empty, ErrorText, Field, IconBtn, Lines, List, Notice, Row, Screen, Segments, Sheet, Stat, Stepper, Txt, money, qty, useColors } from "../../src/ui";
import { ReceiptActions, ReceiptPaper } from "../../src/receipt";
import { ApiError } from "../../src/core/api-client";
import type { Register, Sale } from "../../src/types";

type Period = "today" | "week" | "month";
interface ListItem {
  id: string;
  number: string;
  total: number;
  type: string;
  completedAt: string;
  cashier: string;
  methods: string[];
  positions: number;
  refundOf: string | null;
  hasRefunds: boolean;
}
interface SalesList {
  total: number;
  summary: { sales: number; salesCount: number; refunds: number; refundsCount: number };
  items: ListItem[];
}
const METHOD_ICON = { CASH: "cash-outline", CARD: "card-outline", KASPI_QR: "qr-code-outline" } as const;

export default function Sales() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const can = s.can("pos.sale.create") || s.can("pos.sale.view_all");
  const [period, setPeriod] = useState<Period>("today"),
    [q, setQ] = useState(""),
    [pages, setPages] = useState(1),
    [selected, setSelected] = useState("");
  const draft = useDraft<{ saleId: string; body: RefundInput | null }>("refund", { saleId: "", body: null });
  // Незавершённый возврат открывает свой чек, чтобы его можно было повторить.
  const id = selected || draft.value.saleId;
  const list = useResource<SalesList>(`/pos/sales?period=${period}&limit=${Math.min(100, pages * 25)}${/^\d+$/.test(q.trim()) ? `&q=${q.trim()}` : ""}`, can && !id);
  const time = (iso: string) => new Date(iso).toLocaleTimeString(s.locale === "en" ? "en-GB" : "ru-RU", { hour: "2-digit", minute: "2-digit" });
  const day = (iso: string) => new Date(iso).toLocaleDateString(s.locale === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short" });

  if (!can)
    return (
      <Screen title={m("tab.sales")}>
        <Empty icon="lock-closed-outline" title={m("sales.noRight")} />
      </Screen>
    );
  if (id) return <SaleDetail id={id} draft={draft} onBack={() => setSelected("")} />;

  const data = list.data;
  return (
    <Screen title={s.t("pos.salesAndRefunds")} right={<IconBtn icon="refresh" label={m("common.refresh")} onPress={() => void list.reload()} />}>
      <Chips
        value={period}
        onChange={(p) => {
          setPeriod(p);
          setPages(1);
        }}
        items={[
          { value: "today", label: m("ov.today") },
          { value: "week", label: m("ov.week") },
          { value: "month", label: m("ov.month") },
        ]}
      />
      <Field inCard={false} icon="search" placeholder={s.t("pos.receiptNo", { n: "…" })} keyboardType="number-pad" value={q} onChangeText={setQ} />
      <ErrorText error={list.error || draft.error} />
      {data && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Stat label={`${m("sales.sale")} · ${data.summary.salesCount}`} value={money(data.summary.sales)} />
          <Stat label={`${m("sales.refund")} · ${data.summary.refundsCount}`} value={money(data.summary.refunds)} />
        </View>
      )}
      {list.loading && !data && <Busy />}
      {data && !data.items.length && <Empty icon="receipt-outline" title={m("sales.empty")} text={m("sales.emptyText")} />}
      {!!data?.items.length && (
        <List>
          {data.items.map((r) => {
            const refund = r.type === "REFUND";
            return (
              <Row
                key={r.id}
                icon={refund ? "arrow-undo-outline" : METHOD_ICON[(r.methods[0] as keyof typeof METHOD_ICON) ?? "CASH"] ?? "receipt-outline"}
                iconTone={refund ? "bad" : "accent"}
                title={`№ ${r.number}${refund && r.refundOf ? ` → № ${r.refundOf}` : ""}`}
                subtitle={[period === "today" ? time(r.completedAt) : `${day(r.completedAt)}, ${time(r.completedAt)}`, s.t("pos.pcs", { n: r.positions }), r.cashier].join(" · ")}
                value={(refund ? "−" : "") + money(r.total)}
                valueColor={refund ? c.bad : undefined}
                onPress={() => setSelected(r.id)}
              />
            );
          })}
        </List>
      )}
      {data && data.items.length < data.total && pages * 25 < 100 && <Btn title={m("sales.more")} kind="secondary" onPress={() => setPages((p) => p + 1)} busy={list.loading} />}
    </Screen>
  );
}

function SaleDetail({ id, draft, onBack }: { id: string; draft: ReturnType<typeof useDraft<{ saleId: string; body: RefundInput | null }>>; onBack: () => void }) {
  const s = useSession(),
    m = useMsg();
  const detail = useResource<Sale>(`/pos/sales/${id}`);
  const [refundOpen, setRefundOpen] = useState(!!draft.value.body);
  const [result, setResult] = useState<Sale | null>(null);
  const sale = result ?? detail.data;
  return (
    <Screen
      title={sale ? (sale.type === "REFUND" ? m("sales.refund") : m("sales.sale")) + ` № ${sale.number}` : ""}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={onBack} disabled={!!draft.value.body} />}
      footer={
        !result && sale && sale.type === "SALE" && s.can("pos.sale.refund") ? (
          <Btn title={m("sales.refundTitle")} kind="secondary" icon="arrow-undo-outline" onPress={() => setRefundOpen(true)} disabled={sale.items.every((i) => i.quantity - i.refunded <= 0)} />
        ) : undefined
      }
    >
      <ErrorText error={detail.error} />
      {detail.loading && !sale && <Busy />}
      {result && <Notice tone="ok" icon="checkmark-circle">{m("sales.refundDone", { n: result.number })}</Notice>}
      {sale && (
        <>
          <ReceiptActions sale={sale} />
          <ReceiptPaper sale={sale} />
        </>
      )}
      {detail.data && (
        <RefundSheet
          open={refundOpen}
          sale={detail.data}
          draft={draft}
          onClose={() => setRefundOpen(false)}
          onDone={(r) => {
            setResult(r);
            setRefundOpen(false);
            void detail.reload();
          }}
        />
      )}
    </Screen>
  );
}

function RefundSheet({
  open,
  sale,
  draft,
  onClose,
  onDone,
}: {
  open: boolean;
  sale: Sale;
  draft: ReturnType<typeof useDraft<{ saleId: string; body: RefundInput | null }>>;
  onClose: () => void;
  onDone: (r: Sale) => void;
}) {
  const s = useSession(),
    m = useMsg();
  const pending = draft.value.body;
  const [counts, setCounts] = useState<Record<string, number>>({}),
    [method, setMethod] = useState<"CASH" | "CARD" | "KASPI_QR">(((sale.payments[0]?.method as "CASH") ?? "CASH")),
    [registerId, setRegister] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  const lock = useRef(false);
  const registers = useResource<Register[]>("/pos/registers", open && s.can("pos.sale.create"));
  const openRegs = (registers.data ?? []).filter((r) => r.shift);
  const estimate = sale.items.reduce((sum, i) => sum + Math.round((i.total / i.quantity) * (counts[i.id] ?? 0)), 0);
  const submit = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      let body = pending;
      if (!body) {
        const parsed = refundSchema.safeParse({
          id: Crypto.randomUUID(),
          registerId: registerId || openRegs.find((r) => r.id === sale.registerId)?.id || openRegs[0]?.id || sale.registerId,
          method,
          items: sale.items.filter((i) => (counts[i.id] ?? 0) > 0).map((i) => ({ saleItemId: i.id, quantity: counts[i.id]! })),
        });
        if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
        body = parsed.data;
        await draft.save({ saleId: sale.id, body });
      }
      const r = await s.client.request<Sale>(`/pos/sales/${draft.value.saleId || sale.id}/refund`, { body });
      await draft.save({ saleId: "", body: null });
      setCounts({});
      onDone(r);
    } catch (e) {
      setError(e);
      if (e instanceof ApiError && [400, 403, 404, 409, 422].includes(e.status)) await draft.save({ saleId: "", body: null });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={m("sales.refundTitle")}
      full
      footer={<Btn title={pending ? m("pos.retrySend") : m("sales.refundSum", { x: money(estimate) })} kind="danger" big busy={busy} disabled={!pending && estimate <= 0} onPress={() => void submit()} />}
    >
      <ErrorText error={error} />
      {pending ? (
        <Notice tone="warn" icon="cloud-offline-outline">{m("sales.refundPending")}</Notice>
      ) : (
        <>
          <Txt muted>{m("sales.refundHint")}</Txt>
          <List>
            {sale.items.map((i) => {
              const left = Math.max(0, Math.round((i.quantity - i.refunded) * 1000) / 1000);
              return (
                <View key={i.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, opacity: left ? 1 : 0.5 }}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600">{i.name}</Txt>
                    <Txt muted size={14}>
                      {m("sales.available", { n: `${qty(left)} ${i.unitName}` })}
                    </Txt>
                  </View>
                  <Stepper value={counts[i.id] ?? 0} disabled={!left} onChange={(n) => setCounts((c) => ({ ...c, [i.id]: Math.min(n, left) }))} />
                </View>
              );
            })}
          </List>
          <Segments
            value={method}
            onChange={setMethod}
            items={[
              { value: "CASH", label: s.t("pos.cash"), icon: "cash-outline" },
              { value: "CARD", label: s.t("pos.card"), icon: "card-outline" },
              { value: "KASPI_QR", label: s.t("pos.kaspi"), icon: "qr-code-outline" },
            ]}
          />
          {openRegs.length > 1 && (
            <Chips value={registerId || openRegs[0]!.id} onChange={setRegister} items={openRegs.map((r) => ({ value: r.id, label: r.name }))} />
          )}
          <Card>
            <Lines items={[[s.t("pos.total"), money(estimate), "bold"]]} />
          </Card>
        </>
      )}
    </Sheet>
  );
}
