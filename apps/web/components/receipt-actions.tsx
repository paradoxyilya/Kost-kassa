"use client";
import { useState } from "react";
import QRCode from "qrcode";
import { receiptEmailSchema, receiptHtml, type ReceiptData } from "@kassa/shared";
import { Button, Field, Input, useToast } from "@kassa/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

/** Печать чека (58/80 мм) и отправка на почту — на языке интерфейса кассира. */
export function ReceiptActions({ saleId, demoReceipt }: { saleId?: string; demoReceipt?: ReceiptData }) {
  const { t, locale } = useI18n();
  const [width, setWidth] = useState<58 | 80>(80);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch (e) { toast({ tone: "bad", title: e instanceof Error ? e.message : t("receipt.failed") }); }
    finally { setBusy(false); }
  };
  const print = () => run(async () => {
    const receipt = demoReceipt ?? await api<ReceiptData>(`/pos/sales/${saleId}`);
    const qr = receipt.fiscal?.qrUrl ? await QRCode.toDataURL(receipt.fiscal.qrUrl, { margin: 2, width: 280 }) : undefined;
    const frame = document.createElement("iframe");
    frame.title = t("receipt.print");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
    const loaded = new Promise<void>(resolve => { frame.onload = () => resolve(); });
    frame.srcdoc = receiptHtml(receipt, width, qr, locale);
    document.body.appendChild(frame);
    await loaded;
    const win = frame.contentWindow;
    if (!win) { frame.remove(); throw new Error(t("receipt.printFailed")); }
    win.addEventListener("afterprint", () => frame.remove(), { once: true });
    win.focus(); win.print();
    window.setTimeout(() => frame.remove(), 60_000);
  });
  const send = () => run(async () => {
    const parsed = receiptEmailSchema.safeParse({ email: email.trim(), locale });
    if (!parsed.success) throw new Error(parsed.error.issues[0]!.message);
    await api(`/pos/sales/${saleId}/email`, { body: parsed.data });
    toast({ title: t("receipt.sent") });
  });
  return <div className="space-y-3">
    <div className="flex items-center gap-2">
      <select aria-label={t("receipt.width")} className="rounded border border-line bg-surface p-2" value={width} onChange={e => setWidth(Number(e.target.value) as 58 | 80)}><option value={58}>58 mm</option><option value={80}>80 mm</option></select>
      <Button disabled={busy} onClick={print}>{t("receipt.print")}</Button>
    </div>
    {saleId ? <div className="flex items-end gap-2"><Field label={t("receipt.email")}><Input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.kz" /></Field><Button disabled={busy || !email.trim()} onClick={send}>{t("receipt.send")}</Button></div> : <p className="text-sm text-ink-3">{t("receipt.demo")}</p>}
  </div>;
}
