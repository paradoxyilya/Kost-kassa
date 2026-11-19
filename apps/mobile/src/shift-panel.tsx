import { useState } from "react";
import { View } from "react-native";
import { useSession } from "./session";
import { useMsg } from "./messages";
import { Amount, Btn, Card, ErrorText, Field, Lines, Notice, Numpad, Segments, Sheet, Stat, Txt, formatTyped, money } from "./ui";
import { parseMoney } from "./core/cart";
import type { Register, Shift } from "./types";

/** «12 500,5» с клавиатуры → тиыны; пусто — 0. */
const typed = (v: string) => (v ? parseMoney(v.replace(",", ".")) : 0);

/** Смена закрыта: крупная карточка с клавиатурой для размена и кнопкой «Открыть смену». */
export function OpenShift({ register, reload }: { register: Register; reload: () => Promise<void> }) {
  const s = useSession();
  const m = useMsg();
  const [amount, setAmount] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  if (!s.can("pos.shift.manage"))
    return (
      <Notice tone="warn" icon="lock-closed-outline">
        {m("pos.noShiftRight")}
      </Notice>
    );
  return (
    <View style={{ gap: 12 }}>
      <Card tone="warn">
        <Txt weight="700" size={18}>
          {m("pos.openShiftTitle")}
        </Txt>
        <Txt muted>{m("pos.openShiftText")}</Txt>
      </Card>
      <Amount caption={s.t("shift.openingCash")} value={formatTyped(amount) + " ₸"} size={40} />
      <Numpad value={amount} onChange={setAmount} />
      <ErrorText error={error} />
      <Btn
        title={m("shift.openFor")}
        big
        icon="lock-open-outline"
        busy={busy}
        onPress={async () => {
          const n = typed(amount);
          if (n === null) return setError(new Error(s.t("shift.amountPositive")));
          setBusy(true);
          setError(null);
          try {
            await s.client.request("/pos/shifts", { body: { registerId: register.id, openingCash: n } });
            setAmount("");
            await reload();
          } catch (e) {
            setError(e);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

/** Итоги смены (X-отчёт по открытой, Z-отчёт по закрытой). */
export function ShiftTotalsView({ shift }: { shift: Shift }) {
  const s = useSession();
  const t = shift.totals;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stat label={s.t("report.revenue")} value={money(t.revenue)} />
        <Stat label={s.t("report.receipts")} value={String(t.receipts)} />
      </View>
      <Card>
        <Lines
          items={[
            [s.t("report.cash"), money(t.byMethod.CASH)],
            [s.t("report.card"), money(t.byMethod.CARD)],
            ["Kaspi QR", money(t.byMethod.KASPI_QR)],
            t.refunds > 0 && [s.t("report.refunds", { n: t.refunds }), "−" + money(t.refundTotal)],
            t.discount > 0 && [s.t("report.discounts"), money(t.discount)],
            [s.t("report.opening"), money(t.openingCash)],
            t.cashIn > 0 && [s.t("report.cashIn"), money(t.cashIn)],
            t.cashOut > 0 && [s.t("report.cashOut"), "−" + money(t.cashOut)],
            [s.t("report.inDrawer"), money(t.expectedCash), "bold"],
          ]}
        />
      </Card>
    </View>
  );
}

/** Лист «Смена»: X-отчёт, внесение/изъятие, закрытие с пересчётом. */
export function ShiftSheet({ open, onClose, register, reload }: { open: boolean; onClose: () => void; register: Register; reload: () => Promise<void> }) {
  const s = useSession();
  const m = useMsg();
  const [mode, setMode] = useState<"x" | "cash" | "close">("x"),
    [kind, setKind] = useState<"CASH_IN" | "CASH_OUT">("CASH_IN"),
    [amount, setAmount] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [closed, setClosed] = useState<Shift | null>(null);
  const shift = register.shift;
  const close = () => {
    setMode("x");
    setAmount("");
    setReason("");
    setError(null);
    setClosed(null);
    onClose();
  };
  const act = async () => {
    if (busy || !shift) return;
    const n = typed(amount);
    if (n === null) return setError(new Error(s.t("shift.amountPositive")));
    setBusy(true);
    setError(null);
    try {
      if (mode === "close") {
        setClosed(await s.client.request<Shift>(`/pos/shifts/${shift.id}/close`, { body: amount ? { actualCash: n } : {} }));
      } else {
        if (n <= 0) throw new Error(s.t("shift.amountPositive"));
        await s.client.request(`/pos/shifts/${shift.id}/cash`, { body: { type: kind, amount: n, reason: reason.trim() || undefined } });
        setMode("x");
      }
      setAmount("");
      setReason("");
      await reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const tabs = [
    { value: "x" as const, label: "X" },
    ...(s.can("pos.cash.manage") ? [{ value: "cash" as const, label: m("shift.cashOp") }] : []),
    ...(s.can("pos.shift.manage") ? [{ value: "close" as const, label: m("shift.closeTitle") }] : []),
  ];
  if (closed)
    return (
      <Sheet open={open} onClose={close} title={m("shift.zTitle", { n: closed.number })} footer={<Btn title={s.t("common.done")} onPress={close} />}>
        <Notice tone="ok" icon="checkmark-circle">
          {m("shift.closedAt")}
        </Notice>
        <ShiftTotalsView shift={closed} />
      </Sheet>
    );
  return (
    <Sheet
      open={open}
      onClose={close}
      title={shift ? s.t("shift.title", { n: shift.number }) : m("shift.sheet")}
      footer={
        mode === "x" ? undefined : mode === "close" ? (
          <Btn title={s.t("shift.closeShort")} kind="danger" icon="lock-closed-outline" busy={busy} onPress={() => void act()} big />
        ) : (
          <Btn title={kind === "CASH_IN" ? s.t("shift.cashIn") : s.t("shift.cashOut")} busy={busy} disabled={!amount} onPress={() => void act()} big />
        )
      }
    >
      {!shift ? (
        <Txt muted>{s.t("shift.closed")}</Txt>
      ) : (
        <>
          {tabs.length > 1 && <Segments value={mode} items={tabs} onChange={(v) => { setMode(v); setAmount(""); setError(null); }} />}
          <ErrorText error={error} />
          {mode === "x" && <ShiftTotalsView shift={shift} />}
          {mode === "cash" && (
            <>
              <Segments
                value={kind}
                items={[
                  { value: "CASH_IN", label: s.t("shift.cashIn"), icon: "arrow-down-circle-outline" },
                  { value: "CASH_OUT", label: s.t("shift.cashOut"), icon: "arrow-up-circle-outline" },
                ]}
                onChange={setKind}
              />
              <Amount caption={s.t("shift.amount")} value={formatTyped(amount) + " ₸"} size={36} />
              <Numpad value={amount} onChange={setAmount} />
              <Field inCard={false} placeholder={kind === "CASH_IN" ? s.t("shift.reasonIn") : s.t("shift.reasonOut")} value={reason} onChangeText={setReason} icon="create-outline" />
            </>
          )}
          {mode === "close" && (
            <>
              <Txt muted>{s.t("shift.closeText", { x: money(shift.totals.expectedCash) })}</Txt>
              <Amount caption={m("shift.countCash")} value={(amount ? formatTyped(amount) : formatTyped(String(shift.totals.expectedCash / 100).replace(".", ","))) + " ₸"} size={36} />
              <Numpad value={amount} onChange={setAmount} />
              {!!amount && typed(amount) !== null && <CashDiff expected={shift.totals.expectedCash} actual={typed(amount)!} />}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

function CashDiff({ expected, actual }: { expected: number; actual: number }) {
  const s = useSession();
  const m = useMsg();
  const d = actual - expected;
  if (d === 0) return <Notice tone="ok" icon="checkmark-circle">{m("shift.ok")}</Notice>;
  return (
    <Notice tone="warn" icon="alert-circle">
      {(d > 0 ? s.t("shift.surplus") : s.t("shift.shortage")) + ": " + money(Math.abs(d))}
    </Notice>
  );
}
