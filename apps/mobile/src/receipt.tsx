import { useState } from "react";
import { Share, View } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { receiptEmailSchema, receiptHtml, receiptText } from "@kassa/shared";
import { useSession } from "./session";
import { useMsg } from "./messages";
import { Btn, ErrorText, Field, Lines, Notice, Sheet, Txt, money, qty, radius, useColors } from "./ui";
import type { Sale } from "./types";

const METHOD: Record<string, "pos.cash" | "pos.card" | "pos.kaspi"> = { CASH: "pos.cash", CARD: "pos.card", KASPI_QR: "pos.kaspi" };

/** Чек в виде бумажной ленты: позиции, итоги, оплата. */
export function ReceiptPaper({ sale }: { sale: Sale }) {
  const s = useSession();
  const m = useMsg();
  const c = useColors();
  const date = sale.completedAt ? new Date(sale.completedAt).toLocaleString(s.locale === "en" ? "en-GB" : "ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: radius.l, padding: 16, gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Txt weight="700">{sale.organization.legalName || sale.organization.name}</Txt>
        <Txt muted size={14}>
          {[sale.register, sale.cashier, date].filter(Boolean).join(" · ")}
        </Txt>
      </View>
      <View style={{ borderTopWidth: 1, borderStyle: "dashed", borderColor: c.lineStrong }} />
      {sale.items.map((i, n) => (
        <View key={n} style={{ flexDirection: "row", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Txt>{i.name}</Txt>
            <Txt muted size={14}>
              {qty(i.quantity)} {i.unitName} × {money(i.price)}
            </Txt>
          </View>
          <Txt weight="600">{money(i.total)}</Txt>
        </View>
      ))}
      <View style={{ borderTopWidth: 1, borderStyle: "dashed", borderColor: c.lineStrong }} />
      <Lines
        items={[
          sale.discount > 0 && [s.t("pos.discount"), "−" + money(sale.discount)],
          sale.bonusSpent > 0 && [m("rc.bonus"), "−" + money(sale.bonusSpent)],
          [s.t("pos.total"), money(sale.total), "bold"],
          ...sale.payments.map((p) => [METHOD[p.method] ? s.t(METHOD[p.method]!) : p.method, money(p.amount)] as [string, string]),
          sale.change > 0 && [s.t("pos.change"), money(sale.change)],
          sale.vat > 0 && [m("rc.vat"), money(sale.vat)],
        ]}
      />
      {sale.fiscal && (
        <Txt faint size={13}>
          {s.t("pos.fiscalSign")}: {sale.fiscal.fiscalSign || "—"}
        </Txt>
      )}
    </View>
  );
}

/** Кнопки отправки чека покупателю. */
export function ReceiptActions({ sale }: { sale: Sale }) {
  const s = useSession();
  const m = useMsg();
  const [email, setEmail] = useState(""),
    [mailOpen, setMailOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [sent, setSent] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8 }}>
      <ErrorText error={error} />
      {sent && <Notice tone="ok" icon="checkmark-circle">{s.t("receipt.sent")}</Notice>}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn title={m("pos.shareText")} kind="secondary" icon="chatbubble-ellipses-outline" style={{ flex: 1, paddingHorizontal: 8 }} disabled={busy} onPress={() => void run(async () => void (await Share.share({ message: receiptText(sale, s.locale) })))} />
        <Btn
          title="PDF"
          kind="secondary"
          icon="document-outline"
          style={{ flex: 1, paddingHorizontal: 8 }}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const file = await Print.printToFileAsync({ html: receiptHtml(sale, 80, undefined, s.locale) });
              if (!(await Sharing.isAvailableAsync())) throw new Error(s.t("receipt.failed"));
              await Sharing.shareAsync(file.uri, { mimeType: "application/pdf", UTI: "com.adobe.pdf" });
            })
          }
        />
        <Btn title={m("pos.toEmail")} kind="secondary" icon="mail-outline" style={{ flex: 1, paddingHorizontal: 8 }} disabled={busy} onPress={() => setMailOpen(true)} />
      </View>
      <Sheet
        open={mailOpen}
        onClose={() => setMailOpen(false)}
        title={s.t("receipt.email")}
        footer={
          <Btn
            title={s.t("receipt.send")}
            busy={busy}
            disabled={!email.trim()}
            onPress={() =>
              void run(async () => {
                const p = receiptEmailSchema.safeParse({ email: email.trim(), locale: s.locale });
                if (!p.success) throw new Error(p.error.issues[0]!.message);
                await s.client.request(`/pos/sales/${sale.id}/email`, { body: p.data });
                setSent(true);
                setMailOpen(false);
              })
            }
          />
        }
      >
        <Field icon="mail-outline" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" placeholder="name@example.kz" value={email} onChangeText={setEmail} autoFocus inCard={false} />
        <ErrorText error={error} />
      </Sheet>
    </View>
  );
}
