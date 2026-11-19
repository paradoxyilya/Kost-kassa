// Демо-данные для макетов этапа 2. На следующих этапах заменяются запросами к API.
// Все суммы — целые тиыны.

export interface Product {
  ntin?: string | null;
  id: string;
  name: string;
  sku: string;
  barcode: string;
  category: string;
  unit: string;
  price: number;
  cost: number;
  stock: number;
  min: number;
}

const T = 100;

function p(id: number, name: string, category: string, price: number, cost: number, stock: number, min: number, unit = "шт"): Product {
  return {
    id: String(id),
    name,
    sku: "A-" + String(1000 + id),
    barcode: "48700" + String(10000000 + id * 7919).slice(0, 8),
    category,
    unit,
    price: price * T,
    cost: cost * T,
    stock,
    min,
  };
}

export const CATEGORIES = ["Напитки", "Молочное", "Хлеб и выпечка", "Бакалея", "Снеки", "Для дома"] as const;

export const PRODUCTS: Product[] = [
  p(1, "Вода питьевая «Тассай» 1 л", "Напитки", 290, 185, 64, 24),
  p(2, "Сок яблочный «Gracio» 1 л", "Напитки", 720, 510, 18, 12),
  p(3, "Чай чёрный «Пиала» 100 пакетиков", "Напитки", 1890, 1420, 9, 6),
  p(4, "Кофе молотый «Жокей» 250 г", "Напитки", 2450, 1830, 4, 6),
  p(5, "Кола 0,5 л", "Напитки", 420, 290, 48, 24),
  p(6, "Молоко 3,2 % «Айналайын» 1 л", "Молочное", 560, 430, 22, 20),
  p(7, "Айран 1 л", "Молочное", 490, 360, 15, 10),
  p(8, "Сметана 20 % 400 г", "Молочное", 780, 590, 7, 8),
  p(9, "Творог 9 % 500 г", "Молочное", 1150, 880, 0, 6),
  p(10, "Курт солёный 200 г", "Молочное", 950, 640, 31, 10),
  p(11, "Хлеб пшеничный", "Хлеб и выпечка", 180, 120, 26, 20),
  p(12, "Лепёшка тандырная", "Хлеб и выпечка", 250, 150, 12, 10),
  p(13, "Баурсаки 500 г", "Хлеб и выпечка", 890, 520, 6, 5),
  p(14, "Самса с говядиной", "Хлеб и выпечка", 450, 270, 14, 10),
  p(15, "Рис «Акмаржан» 1 кг", "Бакалея", 760, 560, 40, 15),
  p(16, "Гречка 800 г", "Бакалея", 640, 470, 28, 12),
  p(17, "Масло подсолнечное 1 л", "Бакалея", 990, 790, 19, 10),
  p(18, "Сахар 1 кг", "Бакалея", 520, 430, 3, 15),
  p(19, "Макароны «Corona» 400 г", "Бакалея", 380, 260, 52, 20),
  p(20, "Чипсы картофельные 150 г", "Снеки", 690, 480, 33, 12),
  p(21, "Шоколад «Казахстан» 100 г", "Снеки", 850, 640, 44, 20),
  p(22, "Семечки жареные 200 г", "Снеки", 430, 280, 17, 10),
  p(23, "Средство для посуды 500 мл", "Для дома", 890, 610, 11, 6),
  p(24, "Салфетки бумажные 100 шт", "Для дома", 320, 190, 2, 12),
];

export const STORE = {
  org: "Магазин «Достык»",
  branch: "Абая, 52",
  register: "Касса 1",
  shift: 42,
  shiftOpenedAt: "09:02",
  cashier: "Айгерим С.",
  plan: "Пробный период · 23 дня",
  vatRateBp: 1600,
};

export type Period = "today" | "week" | "month";

/** Детерминированный псевдослучайный ряд — данные не «прыгают» между отрисовками. */
function noise(i: number, seed: number): number {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function revenueSeries(period: Period) {
  if (period === "today") {
    const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
    const shape = [0.3, 0.45, 0.6, 0.95, 1, 0.7, 0.55, 0.6, 0.8, 1.15, 1.05, 0.7, 0.35];
    return hours.map((h, i) => ({
      label: h + ":00",
      current: i <= 9 ? Math.round(shape[i]! * (21000 + noise(i, 1) * 9000)) * T : null,
      previous: Math.round(shape[i]! * (19000 + noise(i, 2) * 8000)) * T,
    }));
  }
  const n = period === "week" ? 7 : 30;
  const days = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
  return Array.from({ length: n }, (_, i) => {
    const weekend = i % 7 === 5 || i % 7 === 6 ? 1.3 : 1;
    return {
      label: period === "week" ? days[i]! : String(i + 1),
      current: Math.round(weekend * (205000 + noise(i, 3) * 90000 + i * 1400)) * T,
      previous: Math.round(weekend * (190000 + noise(i, 4) * 80000)) * T,
    };
  });
}

export function hourlySeries() {
  const shape = [0.25, 0.4, 0.55, 0.9, 1, 0.7, 0.5, 0.55, 0.8, 1.2, 1.05, 0.7, 0.3];
  return shape.map((s, i) => ({ hour: String(9 + i), receipts: Math.round(s * 24 + noise(i, 5) * 4) }));
}

export function kpis(period: Period) {
  const k = period === "today" ? 1 : period === "week" ? 7.4 : 31.2;
  const revenue = Math.round(248_650 * k) * T;
  const receipts = Math.round(137 * k);
  const margin = Math.round(revenue * 0.274);
  return {
    revenue: { value: revenue, delta: period === "month" ? 0.064 : 0.082 },
    receipts: { value: receipts, delta: 0.031 },
    avg: { value: Math.round(revenue / receipts), delta: 0.049 },
    margin: { value: margin, ratio: 0.274, delta: -0.012 },
  };
}

export function topProducts(period: Period) {
  const k = period === "today" ? 1 : period === "week" ? 7 : 30;
  const picks = [5, 1, 11, 6, 21, 14, 15];
  return picks.map((id, i) => {
    const prod = PRODUCTS.find((x) => x.id === String(id))!;
    const qty = Math.round((46 - i * 5 + noise(i, 6) * 4) * k);
    return { name: prod.name, qty, revenue: qty * prod.price, margin: (prod.price - prod.cost) / prod.price };
  });
}

export const STAFF_SALES = [
  { name: "Айгерим Сейтказы", role: "Кассир", share: 0.41 },
  { name: "Данияр Омаров", role: "Кассир", share: 0.33 },
  { name: "Мадина Ахметова", role: "Администратор", share: 0.18 },
  { name: "Ержан Нурланов", role: "Кассир", share: 0.08 },
];

export const BRANCH_SALES = [
  { name: "Абая, 52", share: 0.58 },
  { name: "Сейфуллина, 410", share: 0.42 },
];

export const PAYMENT_SHARES = [
  { name: "Kaspi QR", share: 0.46 },
  { name: "Карта", share: 0.31 },
  { name: "Наличные", share: 0.23 },
];

export const ATTENTION = [
  { tone: "bad" as const, text: "Творог 9 % 500 г закончился", meta: "Абая, 52" },
  { tone: "warn" as const, text: "5 товаров ниже минимального остатка", meta: "Склад" },
  { tone: "warn" as const, text: "Заказ № 318 просрочен на 1 день", meta: "Сервис" },
  { tone: "info" as const, text: "2 чека ждут отправки в ОФД", meta: "Касса 2" },
];
