/**
 * Склад в приложении: тексты (ru/kk/en), типы товара и документов, общие помощники.
 * Повторяет раздел «Склад» сайта: номенклатура, карточка товара, приход, списание, ревизия, перемещение.
 */
import { useSession } from "./session";

export interface StockProduct {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  ntin: string | null;
  category: string;
  unit: string;
  price: number;
  /** null — нет права видеть себестоимость. */
  cost: number | null;
  stock: number;
  min: number;
}
export interface Warehouse {
  id: string;
  name: string;
  branch: { name: string };
}
export type DocType = "RECEIPT" | "WRITE_OFF" | "INVENTORY" | "TRANSFER";
export interface DocRow {
  id: string;
  type: DocType;
  number: string;
  warehouse: string;
  supplier: string | null;
  reason: string | null;
  comment: string | null;
  positions: number;
  totalCost: number | null;
  postedAt: string;
  author: string | null;
}
export interface DocDetail extends Omit<DocRow, "positions" | "warehouse"> {
  warehouse: { id: string; name: string };
  items: { variantId: string; name: string; sku: string; unit: string; quantity: number; unitCost: number | null; expectedQty: number | null; countedQty: number | null }[];
}
export interface CatalogItem {
  name: string;
  ntin: string | null;
  gtin: string | null;
  unit: string | null;
}

export const UNITS = ["шт", "кг", "л", "м", "упак", "усл"];
export const NO_CATEGORY = "Без категории";
/** «12,5» → 12.5; пусто или не число — null. До 3 знаков после запятой. */
export const parseQty = (v: string) => {
  const s = v.replace(/\s/g, "").replace(",", ".");
  return s === "" || !/^\d+(\.\d{0,3})?$/.test(s) ? null : Number(s);
};
/** «1 250,50» ₸ → 125050 тиынов; пусто — undefined, ошибка — NaN. */
export const parseTenge = (v: string) => {
  const s = v.replace(/\s/g, "").replace(",", ".");
  if (s === "") return undefined;
  return /^\d+(\.\d{0,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
};
export const tengeText = (tiyn: number) => String(tiyn / 100).replace(".", ",");
export const markup = (p: { price: number; cost: number | null }) => (p.cost && p.cost > 0 ? `${Math.round(((p.price - p.cost) / p.cost) * 100)} %` : "—");

const ru = {
  title: "Склад",
  sub: "Товаров: {n}",
  noView: "Нет права смотреть товары",
  search: "Название, артикул или штрихкод",
  all: "Все",
  low: "Ниже минимума",
  out: "Нет в наличии",
  belowMin: "мало",
  product: "Товар",
  empty: "Товаров пока нет",
  emptyText: "Добавьте первый товар — сканируйте штрихкод, название подтянется из Национального каталога.",
  nothing: "Ничего не нашлось",
  reset: "Сбросить фильтры",
  stockSum: "Остатки по себестоимости",
  retailSum: "В розничных ценах",
  offline: "Нет связи — показан последний сохранённый список",
  // карточка
  price: "Цена",
  cost: "Себестоимость",
  markup: "Наценка",
  sku: "Артикул",
  barcode: "Штрихкод",
  ntin: "NTIN",
  category: "Категория",
  unit: "Единица",
  stock: "Остаток",
  min: "Мин. остаток",
  inStock: "На складах: {n}",
  edit: "Изменить карточку",
  // форма
  newTitle: "Новый товар",
  editTitle: "Карточка товара",
  barcodeHint: "Сканируйте или введите — название подтянется из Национального каталога (НКТ)",
  nkt: "Найти в НКТ",
  needCode: "Введите штрихкод (8–14 цифр) или название от 3 букв",
  pickCard: "Выберите карточку из Национального каталога",
  nothingNkt: "В Национальном каталоге ничего не нашлось — заполните вручную",
  foundNkt: "Найдено в НКТ: {n}",
  name: "Название",
  namePh: "Молоко 3,2 % 1 л",
  categoryPh: "Молочное",
  ntinNote: "NTIN {n} — из Национального каталога",
  priceT: "Цена продажи, ₸",
  costT: "Себестоимость, ₸",
  purchaseT: "Закупочная цена, ₸",
  stockNow: "Остаток сейчас",
  stockHint: "Остаток меняется приходом, списанием или ревизией",
  minStock: "Мин. остаток",
  minHint: "Ниже этого количества товар попадёт в «Ниже минимума»",
  noPriceRight: "Нет права менять цены",
  optional: "необязательно",
  add: "Добавить товар",
  save: "Сохранить",
  added: "Товар «{n}» добавлен",
  saved: "Карточка сохранена",
  del: "Удалить товар",
  confirmDel: "Удалить «{n}»? Удалить можно только товар с нулевым остатком; история продаж сохранится.",
  deleted: "Товар удалён",
  badMoney: "Введите сумму числом, например 1250 или 1250,50",
  badNumber: "Введите число",
  notFoundProduct: "Товар не найден — возможно, его удалили",
  // документы
  docs: "Документы",
  "RECEIPT.title": "Приходы",
  "WRITE_OFF.title": "Списания",
  "INVENTORY.title": "Ревизии",
  "TRANSFER.title": "Перемещения",
  "RECEIPT.one": "Приход",
  "WRITE_OFF.one": "Списание",
  "INVENTORY.one": "Ревизия",
  "TRANSFER.one": "Перемещение",
  "RECEIPT.create": "Новый приход",
  "WRITE_OFF.create": "Новое списание",
  "INVENTORY.create": "Новая ревизия",
  "TRANSFER.create": "Новое перемещение",
  "RECEIPT.hint": "Поступление товара от поставщика",
  "WRITE_OFF.hint": "Порча, истёк срок, бой",
  "INVENTORY.hint": "Пересчёт товара на складе",
  "TRANSFER.hint": "Между складами и филиалами",
  "RECEIPT.done": "Приход № {n} проведён",
  "WRITE_OFF.done": "Списание № {n} проведено",
  "TRANSFER.done": "Перемещение № {n} проведено",
  noDocs: "Документов пока нет",
  noDocsText: "Проведённые документы появятся здесь и на сайте.",
  positions: "позиций: {n}",
  noRight: "Нет права проводить складские документы",
  supplier: "Поставщик",
  supplierPh: "ТОО «Поставщик»",
  reason: "Причина",
  reasonPh: "Порча, истёк срок, бой…",
  comment: "Комментарий",
  commentPh: "Накладная № 15",
  from: "Со склада",
  to: "На склад",
  warehouse: "Склад",
  needTwoWh: "Для перемещения нужно минимум два склада — добавьте склад в «Филиалы и кассы».",
  sameWh: "Выберите разные склады",
  pickWh: "Выберите склад",
  qty: "Количество",
  have: "на складе {n}",
  addHint: "Добавьте товары поиском или сканером",
  lines: "Позиций: {n}",
  post: "Провести",
  needLines: "Добавьте товары с количеством больше нуля",
  needReason: "Укажите причину — от 3 букв",
  badQty: "Проверьте количество: до 3 знаков после запятой",
  over: "Больше, чем на складе",
  unknownCode: "Товар с кодом {q} не найден",
  added1: "{n} · {q}",
  clear: "Очистить",
  was: "По учёту",
  counted: "Посчитано",
  diff: "Разница",
  shortage: "Недостача",
  surplus: "Излишек",
  noDiff: "Без расхождений",
  total: "Итого по себестоимости",
  author: "Провёл",
  loadFailed: "Не удалось загрузить",
};
type Key = keyof typeof ru;

const kk: Record<Key, string> = {
  title: "Қойма",
  sub: "Тауарлар: {n}",
  noView: "Тауарларды көруге құқық жоқ",
  search: "Атауы, артикул немесе штрихкод",
  all: "Барлығы",
  low: "Минимумнан төмен",
  out: "Қалдық жоқ",
  belowMin: "аз",
  product: "Тауар",
  empty: "Әзірге тауар жоқ",
  emptyText: "Бірінші тауарды қосыңыз — штрихкодты сканерлеңіз, атауы Ұлттық каталогтан алынады.",
  nothing: "Ештеңе табылмады",
  reset: "Сүзгілерді тазалау",
  stockSum: "Өзіндік құн бойынша қалдық",
  retailSum: "Бөлшек бағамен",
  offline: "Байланыс жоқ — соңғы сақталған тізім көрсетілген",
  price: "Баға",
  cost: "Өзіндік құн",
  markup: "Үстеме",
  sku: "Артикул",
  barcode: "Штрихкод",
  ntin: "NTIN",
  category: "Санат",
  unit: "Өлшем бірлігі",
  stock: "Қалдық",
  min: "Ең аз қалдық",
  inStock: "Қоймаларда: {n}",
  edit: "Карточканы өзгерту",
  newTitle: "Жаңа тауар",
  editTitle: "Тауар карточкасы",
  barcodeHint: "Сканерлеңіз немесе енгізіңіз — атауы Ұлттық каталогтан (ҰКТ) алынады",
  nkt: "ҰКТ-дан табу",
  needCode: "Штрихкодты (8–14 сан) немесе 3 әріптен атауды енгізіңіз",
  pickCard: "Ұлттық каталогтан карточканы таңдаңыз",
  nothingNkt: "Ұлттық каталогта ештеңе табылмады — қолмен толтырыңыз",
  foundNkt: "ҰКТ-да табылды: {n}",
  name: "Атауы",
  namePh: "Сүт 3,2 % 1 л",
  categoryPh: "Сүт өнімдері",
  ntinNote: "NTIN {n} — Ұлттық каталогтан",
  priceT: "Сату бағасы, ₸",
  costT: "Өзіндік құн, ₸",
  purchaseT: "Сатып алу бағасы, ₸",
  stockNow: "Қазіргі қалдық",
  stockHint: "Қалдық кіріс, есептен шығару немесе түгендеу арқылы өзгереді",
  minStock: "Ең аз қалдық",
  minHint: "Осы мөлшерден төмен болса, тауар «Минимумнан төмен» тізіміне түседі",
  noPriceRight: "Бағаны өзгертуге құқық жоқ",
  optional: "міндетті емес",
  add: "Тауар қосу",
  save: "Сақтау",
  added: "«{n}» тауары қосылды",
  saved: "Карточка сақталды",
  del: "Тауарды жою",
  confirmDel: "«{n}» жойылсын ба? Тек қалдығы нөл тауарды жоюға болады; сату тарихы сақталады.",
  deleted: "Тауар жойылды",
  badMoney: "Соманы санмен енгізіңіз, мысалы 1250 немесе 1250,50",
  badNumber: "Сан енгізіңіз",
  notFoundProduct: "Тауар табылмады — мүмкін, ол жойылған",
  docs: "Құжаттар",
  "RECEIPT.title": "Кірістер",
  "WRITE_OFF.title": "Есептен шығару",
  "INVENTORY.title": "Түгендеулер",
  "TRANSFER.title": "Ауыстырулар",
  "RECEIPT.one": "Кіріс",
  "WRITE_OFF.one": "Есептен шығару",
  "INVENTORY.one": "Түгендеу",
  "TRANSFER.one": "Ауыстыру",
  "RECEIPT.create": "Жаңа кіріс",
  "WRITE_OFF.create": "Жаңа есептен шығару",
  "INVENTORY.create": "Жаңа түгендеу",
  "TRANSFER.create": "Жаңа ауыстыру",
  "RECEIPT.hint": "Жеткізушіден тауар түсуі",
  "WRITE_OFF.hint": "Бүліну, мерзімі өту, сыну",
  "INVENTORY.hint": "Қоймадағы тауарды қайта санау",
  "TRANSFER.hint": "Қоймалар мен филиалдар арасында",
  "RECEIPT.done": "№ {n} кіріс өткізілді",
  "WRITE_OFF.done": "№ {n} есептен шығару өткізілді",
  "TRANSFER.done": "№ {n} ауыстыру өткізілді",
  noDocs: "Әзірге құжат жоқ",
  noDocsText: "Өткізілген құжаттар осында және сайтта көрінеді.",
  positions: "позициялар: {n}",
  noRight: "Қойма құжаттарын өткізуге құқық жоқ",
  supplier: "Жеткізуші",
  supplierPh: "«Жеткізуші» ЖШС",
  reason: "Себеп",
  reasonPh: "Бүліну, мерзімі өтті, сынды…",
  comment: "Түсініктеме",
  commentPh: "№ 15 жүкқұжат",
  from: "Қоймадан",
  to: "Қоймаға",
  warehouse: "Қойма",
  needTwoWh: "Ауыстыру үшін кемінде екі қойма керек — «Филиалдар мен кассалар» бөлімінде қойма қосыңыз.",
  sameWh: "Әртүрлі қоймаларды таңдаңыз",
  pickWh: "Қойманы таңдаңыз",
  qty: "Саны",
  have: "қоймада {n}",
  addHint: "Тауарларды іздеу немесе сканер арқылы қосыңыз",
  lines: "Позициялар: {n}",
  post: "Өткізу",
  needLines: "Саны нөлден көп тауарларды қосыңыз",
  needReason: "Себебін көрсетіңіз — 3 әріптен",
  badQty: "Санын тексеріңіз: үтірден кейін 3 таңбаға дейін",
  over: "Қоймадағыдан көп",
  unknownCode: "{q} кодты тауар табылмады",
  added1: "{n} · {q}",
  clear: "Тазалау",
  was: "Есеп бойынша",
  counted: "Саналды",
  diff: "Айырма",
  shortage: "Жетіспеушілік",
  surplus: "Артық",
  noDiff: "Айырмашылық жоқ",
  total: "Өзіндік құн бойынша барлығы",
  author: "Өткізген",
  loadFailed: "Жүктеу мүмкін болмады",
};

const en: Record<Key, string> = {
  title: "Stock",
  sub: "Products: {n}",
  noView: "No permission to view products",
  search: "Name, SKU or barcode",
  all: "All",
  low: "Below minimum",
  out: "Out of stock",
  belowMin: "low",
  product: "Product",
  empty: "No products yet",
  emptyText: "Add your first product — scan the barcode and the name comes from the National Catalogue.",
  nothing: "Nothing found",
  reset: "Reset filters",
  stockSum: "Stock at cost",
  retailSum: "At retail prices",
  offline: "No connection — showing the last saved list",
  price: "Price",
  cost: "Cost",
  markup: "Markup",
  sku: "SKU",
  barcode: "Barcode",
  ntin: "NTIN",
  category: "Category",
  unit: "Unit",
  stock: "Stock",
  min: "Min. stock",
  inStock: "In warehouses: {n}",
  edit: "Edit product",
  newTitle: "New product",
  editTitle: "Product card",
  barcodeHint: "Scan or type it — the name comes from the National Catalogue (NCT)",
  nkt: "Find in NCT",
  needCode: "Enter a barcode (8–14 digits) or a name of 3+ letters",
  pickCard: "Pick a card from the National Catalogue",
  nothingNkt: "Nothing found in the National Catalogue — fill in manually",
  foundNkt: "Found in NCT: {n}",
  name: "Name",
  namePh: "Milk 3.2% 1 l",
  categoryPh: "Dairy",
  ntinNote: "NTIN {n} — from the National Catalogue",
  priceT: "Selling price, ₸",
  costT: "Cost, ₸",
  purchaseT: "Purchase price, ₸",
  stockNow: "Current stock",
  stockHint: "Stock changes through receipts, write-offs or stock counts",
  minStock: "Min. stock",
  minHint: "Below this quantity the product shows up in “Below minimum”",
  noPriceRight: "No permission to change prices",
  optional: "optional",
  add: "Add product",
  save: "Save",
  added: "Product “{n}” added",
  saved: "Product saved",
  del: "Delete product",
  confirmDel: "Delete “{n}”? Only products with zero stock can be deleted; sales history is kept.",
  deleted: "Product deleted",
  badMoney: "Enter an amount as a number, e.g. 1250 or 1250.50",
  badNumber: "Enter a number",
  notFoundProduct: "Product not found — it may have been deleted",
  docs: "Documents",
  "RECEIPT.title": "Receipts",
  "WRITE_OFF.title": "Write-offs",
  "INVENTORY.title": "Stock counts",
  "TRANSFER.title": "Transfers",
  "RECEIPT.one": "Receipt",
  "WRITE_OFF.one": "Write-off",
  "INVENTORY.one": "Stock count",
  "TRANSFER.one": "Transfer",
  "RECEIPT.create": "New receipt",
  "WRITE_OFF.create": "New write-off",
  "INVENTORY.create": "New stock count",
  "TRANSFER.create": "New transfer",
  "RECEIPT.hint": "Goods arriving from a supplier",
  "WRITE_OFF.hint": "Spoiled, expired, broken",
  "INVENTORY.hint": "Recount goods in a warehouse",
  "TRANSFER.hint": "Between warehouses and branches",
  "RECEIPT.done": "Receipt No. {n} posted",
  "WRITE_OFF.done": "Write-off No. {n} posted",
  "TRANSFER.done": "Transfer No. {n} posted",
  noDocs: "No documents yet",
  noDocsText: "Posted documents appear here and on the website.",
  positions: "lines: {n}",
  noRight: "No permission to post stock documents",
  supplier: "Supplier",
  supplierPh: "Supplier LLP",
  reason: "Reason",
  reasonPh: "Spoiled, expired, broken…",
  comment: "Comment",
  commentPh: "Waybill No. 15",
  from: "From warehouse",
  to: "To warehouse",
  warehouse: "Warehouse",
  needTwoWh: "A transfer needs at least two warehouses — add one in “Branches and registers”.",
  sameWh: "Choose different warehouses",
  pickWh: "Choose a warehouse",
  qty: "Quantity",
  have: "in stock {n}",
  addHint: "Add products by search or scanner",
  lines: "Lines: {n}",
  post: "Post",
  needLines: "Add products with a quantity above zero",
  needReason: "Give a reason — 3+ letters",
  badQty: "Check the quantity: up to 3 decimal places",
  over: "More than in stock",
  unknownCode: "No product with code {q}",
  added1: "{n} · {q}",
  clear: "Clear",
  was: "On record",
  counted: "Counted",
  diff: "Difference",
  shortage: "Shortage",
  surplus: "Surplus",
  noDiff: "No differences",
  total: "Total at cost",
  author: "Posted by",
  loadFailed: "Could not load",
};

const DICT = { ru, kk, en };
export type StockKey = Key;
export function useStockMsg() {
  const { locale } = useSession();
  return (key: Key, vars?: Record<string, string | number>) => {
    let text = DICT[locale][key] ?? ru[key];
    if (vars) for (const [k, v] of Object.entries(vars)) text = text.split(`{${k}}`).join(String(v));
    return text;
  };
}
/** Дата и время документа на языке интерфейса. */
export function useWhen() {
  const { locale } = useSession();
  return (iso: string) => new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
