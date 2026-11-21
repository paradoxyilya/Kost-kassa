// сборка XML счёта-фактуры для ИС ЭСФ (формат v2). xsd в открытом доступе нет,
// поля собраны по выгрузкам 1С и сверяются с ответами тестового контура test3.esf.kgd.gov.kz

export interface EsfParty {
  name: string;
  tin: string | null;
  address: string | null;
}
export interface EsfLine {
  name: string;
  unitName: string;
  quantity: number;
  price: number; // тиын за единицу, с НДС
  total: number; // тиын, с НДС
  vatRateBp: number;
  vatAmount: number; // тиын
}
export interface EsfInput {
  num: string;
  date: Date;
  seller: EsfParty & { isVatPayer: boolean; vatSeries: string | null; vatNumber: string | null };
  customer: EsfParty;
  operatorFullname: string;
  lines: EsfLine[];
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (tiyn: number) => (tiyn / 100).toFixed(2);
const qty = (n: number) => String(Math.round(n * 1000) / 1000);
const day = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.${d.getUTCFullYear()}`;

// коды единиц по ОКЕИ (классификатор единиц измерения)
const UNIT_CODE: Record<string, string> = { шт: "796", кг: "166", л: "112", м: "006", упак: "778", усл: "796" };

function party(tag: string, p: EsfParty, extra = "") {
  return `<${tag}>${p.address ? `<address>${esc(p.address)}</address>` : ""}${tag !== "consignor" && tag !== "seller" ? "<countryCode>KZ</countryCode>" : ""}${extra}<name>${esc(p.name)}</name>${p.tin ? `<tin>${esc(p.tin)}</tin>` : ""}</${tag}>`;
}

export function buildEsfXml(i: EsfInput): string {
  const vat = i.seller.isVatPayer;
  const rows = i.lines.map((l, idx) => {
    const withoutTax = l.total - (vat ? l.vatAmount : 0);
    const rate = vat ? String(l.vatRateBp / 100) : null;
    return (
      "<product>" +
      `<catalogTruId>${idx + 1}</catalogTruId>` +
      `<description>${esc(l.name)}</description>` +
      (vat ? `<ndsAmount>${money(l.vatAmount)}</ndsAmount><ndsRate>${rate}</ndsRate>` : "") +
      `<priceWithTax>${money(l.total)}</priceWithTax>` +
      `<priceWithoutTax>${money(withoutTax)}</priceWithoutTax>` +
      `<quantity>${qty(l.quantity)}</quantity>` +
      "<truOriginCode>6</truOriginCode>" +
      `<turnoverSize>${money(withoutTax)}</turnoverSize>` +
      `<unitCode>${UNIT_CODE[l.unitName] ?? "796"}</unitCode>` +
      `<unitNomenclature>${esc(l.unitName)}</unitNomenclature>` +
      `<unitPrice>${money(Math.round(withoutTax / Math.max(l.quantity, 0.001)))}</unitPrice>` +
      "</product>"
    );
  });
  const total = i.lines.reduce((s, l) => s + l.total, 0);
  const totalVat = vat ? i.lines.reduce((s, l) => s + l.vatAmount, 0) : 0;
  const sellerExtra = vat && i.seller.vatSeries && i.seller.vatNumber ? `<certificateNum>${esc(i.seller.vatNumber)}</certificateNum><certificateSeries>${esc(i.seller.vatSeries)}</certificateSeries>` : "";
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<v2:invoice xmlns:a="abstractInvoice.esf" xmlns:v2="v2.esf">' +
    `<date>${day(i.date)}</date>` +
    "<invoiceType>ORDINARY_INVOICE</invoiceType>" +
    `<num>${esc(i.num)}</num>` +
    `<operatorFullname>${esc(i.operatorFullname)}</operatorFullname>` +
    `<turnoverDate>${day(i.date)}</turnoverDate>` +
    party("consignee", i.customer) +
    party("consignor", i.seller) +
    `<customers>${party("customer", i.customer)}</customers>` +
    "<deliveryTerm><hasContract>false</hasContract></deliveryTerm>" +
    "<productSet>" +
    "<currencyCode>KZT</currencyCode>" +
    `<products>${rows.join("")}</products>` +
    "<totalExciseAmount>0.00</totalExciseAmount>" +
    `<totalNdsAmount>${money(totalVat)}</totalNdsAmount>` +
    `<totalPriceWithTax>${money(total)}</totalPriceWithTax>` +
    `<totalPriceWithoutTax>${money(total - totalVat)}</totalPriceWithoutTax>` +
    `<totalTurnoverSize>${money(total - totalVat)}</totalTurnoverSize>` +
    "</productSet>" +
    `<sellers>${party("seller", i.seller, sellerExtra)}</sellers>` +
    "</v2:invoice>"
  );
}
