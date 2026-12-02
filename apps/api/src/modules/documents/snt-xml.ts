// сборка XML сопроводительной накладной на товары (СНТ) для ИС ЭСФ, версия SntV1.
// xsd тела в открытом доступе нет (только в SDK с сайта КГД). обёртка запроса взята из WSDL
// SntWebService (sntUploadRequest -> sntInfoList/sntInfo{sntBody, version, signature, signatureType}).
// имена полей тела - по кодам ошибок ФЛК из того же WSDL (seller/customer, consignor/consignee,
// shippingDate, actualAddress, tnvedCode, truOriginCode, measureUnitCode) и по аналогии с ЭСФ v2.
// формат сверяется на test3: кнопка «Образец с портала» достаёт СНТ, созданную вручную на портале,
// а при отказе ИС ЭСФ возвращает список полей с ошибками.

export interface SntParty {
  name: string;
  tin: string | null;
  address: string | null;
}
export interface SntLine {
  name: string;
  unitName: string;
  tnvedCode: string;
  quantity: number;
  price: number; // тиын за единицу, с НДС
  total: number; // тиын, с НДС
  vatRateBp: number;
  vatAmount: number; // тиын
}
export interface SntInput {
  num: string;
  date: Date;
  shippingDate: Date;
  seller: SntParty & { isVatPayer: boolean };
  customer: SntParty;
  lines: SntLine[];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (tiyn: number) => (tiyn / 100).toFixed(2);
const qty = (n: number) => String(Math.round(n * 1000) / 1000);
const day = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;

// коды единиц по ОКЕИ, как в ЭСФ
const UNIT_CODE: Record<string, string> = { шт: "796", кг: "166", л: "112", м: "006", упак: "778", усл: "796" };

function party(tag: string, p: SntParty) {
  return `<${tag}>${p.address ? `<actualAddress>${esc(p.address)}</actualAddress>` : ""}<countryCode>KZ</countryCode><name>${esc(p.name)}</name>${p.tin ? `<tin>${esc(p.tin)}</tin>` : ""}</${tag}>`;
}

export function buildSntXml(i: SntInput): string {
  const vat = i.seller.isVatPayer;
  const rows = i.lines.map((l, idx) => {
    const withoutTax = l.total - (vat ? l.vatAmount : 0);
    return (
      "<product>" +
      `<productNumber>${idx + 1}</productNumber>` +
      // 6 - товар не из перечня, произведён или ввезён не плательщиком (как в ЭСФ)
      "<truOriginCode>6</truOriginCode>" +
      `<productName>${esc(l.name)}</productName>` +
      `<tnvedCode>${esc(l.tnvedCode)}</tnvedCode>` +
      `<measureUnitCode>${UNIT_CODE[l.unitName] ?? "796"}</measureUnitCode>` +
      `<measureUnitName>${esc(l.unitName)}</measureUnitName>` +
      `<quantity>${qty(l.quantity)}</quantity>` +
      `<price>${money(Math.round(withoutTax / Math.max(l.quantity, 0.001)))}</price>` +
      `<priceWithoutTax>${money(withoutTax)}</priceWithoutTax>` +
      (vat ? `<ndsRate>${l.vatRateBp / 100}</ndsRate><ndsAmount>${money(l.vatAmount)}</ndsAmount>` : "") +
      `<priceWithTax>${money(l.total)}</priceWithTax>` +
      "</product>"
    );
  });
  const total = i.lines.reduce((s, l) => s + l.total, 0);
  const totalVat = vat ? i.lines.reduce((s, l) => s + l.vatAmount, 0) : 0;
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<v1:snt xmlns:v1="v1.snt">' +
    `<date>${day(i.date)}</date>` +
    `<number>${esc(i.num)}</number>` +
    `<shippingDate>${day(i.shippingDate)}</shippingDate>` +
    party("seller", i.seller) +
    party("customer", i.customer) +
    party("consignor", i.seller) +
    party("consignee", i.customer) +
    "<productSet>" +
    "<currencyCode>KZT</currencyCode>" +
    `<products>${rows.join("")}</products>` +
    `<totalSumWithoutTax>${money(total - totalVat)}</totalSumWithoutTax>` +
    `<totalNdsAmount>${money(totalVat)}</totalNdsAmount>` +
    `<totalSumWithTax>${money(total)}</totalSumWithTax>` +
    "</productSet>" +
    "</v1:snt>"
  );
}
