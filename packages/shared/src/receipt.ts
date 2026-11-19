import { z } from "zod";

export const receiptEmailSchema = z.object({ email: z.email("Укажите корректную почту").max(254), locale: z.enum(["ru", "kk", "en"]).optional() });
export interface ReceiptData {
  number: string; type: string; completedAt: string | Date | null;
  organization: { name: string; legalName: string | null; bin: string | null; address: string | null; timezone: string };
  register: string; registrationNumber: string | null; serialNumber: string | null;
  cashier: string; total: number; vat: number; discount: number; change: number; bonusSpent: number;
  items: { name: string; quantity: number; unitName: string; price: number; total: number; vatRateBp: number }[];
  payments: { method: string; amount: number }[];
  fiscal: { provider?: string; status: string; fiscalSign: string | null; qrUrl: string | null } | null;
}
export const escapeReceiptHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

type ReceiptLocale = "ru" | "kk" | "en";
/** Подписи чека на трёх языках. Числа и суммы — в одном формате для всех языков. */
export const RECEIPT_TEXT: Record<ReceiptLocale, Record<string, string>> = {
  ru: { bin: "БИН/ИИН", noBin: "не указан", noAddress: "Адрес не указан", test: "ТЕСТОВЫЙ ЧЕК — НЕ ФИСКАЛЬНЫЙ", sale: "Продажа", refund: "Возврат", register: "Касса", rnm: "РНМ", serial: "Заводской №", notSet: "не указан", cashier: "Кассир", vat: "НДС", discount: "Скидка", bonus: "Бонусами", total: "ИТОГО", vatIncl: "В том числе НДС", CASH: "Наличные", CARD: "Карта", KASPI_QR: "Kaspi QR", change: "Сдача", fp: "ФП", waitOfd: "ожидает ОФД", receipt: "Чек", qr: "QR чека", subject: "Чек № {n} — Kassa" },
  kk: { bin: "БСН/ЖСН", noBin: "көрсетілмеген", noAddress: "Мекенжай көрсетілмеген", test: "СЫНАҚ ЧЕГІ — ФИСКАЛДЫ ЕМЕС", sale: "Сату", refund: "Қайтару", register: "Касса", rnm: "ТНН", serial: "Зауыттық №", notSet: "көрсетілмеген", cashier: "Кассир", vat: "ҚҚС", discount: "Жеңілдік", bonus: "Бонуспен", total: "БАРЛЫҒЫ", vatIncl: "Оның ішінде ҚҚС", CASH: "Қолма-қол", CARD: "Карта", KASPI_QR: "Kaspi QR", change: "Қайтарым", fp: "ФБ", waitOfd: "ФДО күтуде", receipt: "Чек", qr: "Чектің QR-коды", subject: "№ {n} чек — Kassa" },
  en: { bin: "BIN/IIN", noBin: "not set", noAddress: "Address not set", test: "TEST RECEIPT — NOT FISCAL", sale: "Sale", refund: "Refund", register: "Register", rnm: "Reg. No.", serial: "Serial No.", notSet: "not set", cashier: "Cashier", vat: "VAT", discount: "Discount", bonus: "Paid with bonuses", total: "TOTAL", vatIncl: "Incl. VAT", CASH: "Cash", CARD: "Card", KASPI_QR: "Kaspi QR", change: "Change", fp: "Fiscal sign", waitOfd: "awaiting OFD", receipt: "Receipt", qr: "Receipt QR code", subject: "Receipt No. {n} — Kassa" },
};
const DATE_LOCALE: Record<ReceiptLocale, string> = { ru: "ru-RU", kk: "kk-KZ", en: "en-GB" };
const money = (n: number) => (n / 100).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₸";

export function receiptSubject(number: string, locale: ReceiptLocale = "ru") {
  return RECEIPT_TEXT[locale].subject!.replace("{n}", number);
}

export function receiptText(s: ReceiptData, locale: ReceiptLocale = "ru"): string {
  const o = s.organization;
  const t = RECEIPT_TEXT[locale];
  return [o.legalName || o.name, `${t.bin}: ${o.bin || t.noBin}`, o.address || t.noAddress,
    s.fiscal?.provider === "MOCK" ? t.test : "",
    `${s.type === "REFUND" ? t.refund : t.sale} № ${s.number}`,
    s.completedAt ? new Date(s.completedAt).toLocaleString(DATE_LOCALE[locale], { timeZone: o.timezone }) : "",
    `${t.register}: ${s.register}`, `${t.rnm}: ${s.registrationNumber || t.notSet}`, `${t.serial}: ${s.serialNumber || t.notSet}`, `${t.cashier}: ${s.cashier}`,
    ...s.items.map(i => `${i.name}\n${i.quantity} ${i.unitName} × ${money(i.price)} = ${money(i.total)}; ${t.vat} ${i.vatRateBp / 100}%`),
    `${t.discount}: ${money(s.discount)}`, `${t.bonus}: ${money(s.bonusSpent)}`, `${t.total}: ${money(s.total)}`, `${t.vatIncl}: ${money(s.vat)}`,
    ...s.payments.map(p => `${t[p.method] || p.method}: ${money(p.amount)}`),
    `${t.change}: ${money(s.change)}`, `${t.fp}: ${s.fiscal?.fiscalSign || t.waitOfd}`, s.fiscal?.qrUrl || ""].filter(Boolean).join("\n");
}
export function receiptHtml(s: ReceiptData, width: 58 | 80 = 80, qrDataUrl?: string, locale: ReceiptLocale = "ru"): string {
  const t = RECEIPT_TEXT[locale];
  const qr = qrDataUrl?.startsWith("data:image/png;base64,") ? `<img alt="${escapeReceiptHtml(t.qr!)}" width="140" height="140" src="${escapeReceiptHtml(qrDataUrl)}">` : "";
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${escapeReceiptHtml(t.receipt!)} ${escapeReceiptHtml(s.number)}</title><style>@page{size:${width}mm auto;margin:0}body{margin:0;background:white;color:black}main{box-sizing:border-box;width:${width}mm;padding:4mm;font:12px monospace}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}img{display:block;margin:auto}</style></head><body><main><pre>${escapeReceiptHtml(receiptText(s, locale))}</pre>${qr}</main></body></html>`;
}
