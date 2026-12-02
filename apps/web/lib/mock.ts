// демо-данные, их показываем в демо-режиме.
// все суммы в тиынах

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

// демо: столовая и буфет Костанайского колледжа цифровой индустрии (Костанай, пр. Абая, 35, инфа с kkci.edu.kz).
// меню, цены, продажи и сотрудники выдуманы, это не реальные данные колледжа
export const CATEGORIES = ["Горячие блюда", "Выпечка", "Напитки", "Буфет", "Канцтовары"] as const;

export const PRODUCTS: Product[] = [
  p(1, "Комплексный обед (суп, второе, чай)", "Горячие блюда", 1200, 780, 60, 20, "порц"),
  p(2, "Суп-лапша куриная", "Горячие блюда", 450, 260, 35, 10, "порц"),
  p(3, "Борщ со сметаной", "Горячие блюда", 500, 300, 28, 10, "порц"),
  p(4, "Плов с говядиной", "Горячие блюда", 850, 520, 30, 10, "порц"),
  p(5, "Котлета с пюре", "Горячие блюда", 750, 450, 24, 10, "порц"),
  p(6, "Манты (4 шт)", "Горячие блюда", 800, 470, 4, 8, "порц"),
  p(7, "Салат овощной", "Горячие блюда", 300, 160, 18, 8, "порц"),
  p(8, "Самса с говядиной", "Выпечка", 350, 190, 42, 15),
  p(9, "Пирожок с картофелем", "Выпечка", 200, 95, 55, 20),
  p(10, "Беляш", "Выпечка", 300, 160, 26, 15),
  p(11, "Баурсаки (5 шт)", "Выпечка", 250, 120, 30, 10),
  p(12, "Булочка с повидлом", "Выпечка", 180, 85, 0, 15),
  p(13, "Чай чёрный с сахаром", "Напитки", 100, 30, 200, 50, "стак"),
  p(14, "Кофе 3 в 1", "Напитки", 200, 80, 120, 40, "стак"),
  p(15, "Компот из сухофруктов", "Напитки", 150, 55, 80, 30, "стак"),
  p(16, "Вода питьевая 0,5 л", "Напитки", 200, 110, 64, 24),
  p(17, "Сок яблочный 0,2 л", "Напитки", 250, 150, 36, 24),
  p(18, "Айран 0,5 л", "Напитки", 300, 190, 9, 12),
  p(19, "Шоколадный батончик", "Буфет", 350, 230, 40, 20),
  p(20, "Печенье овсяное 200 г", "Буфет", 400, 260, 22, 10),
  p(21, "Чипсы 70 г", "Буфет", 450, 300, 30, 12),
  p(22, "Тетрадь 48 листов", "Канцтовары", 250, 140, 70, 30),
  p(23, "Ручка шариковая синяя", "Канцтовары", 100, 45, 150, 50),
  p(24, "Флешка 32 ГБ", "Канцтовары", 3500, 2500, 3, 5),
];

export const STORE = {
  org: "Костанайский колледж цифровой индустрии — столовая",
  branch: "Учебный корпус, пр. Абая, 35",
  register: "Касса столовой",
  shift: 42,
  shiftOpenedAt: "08:05",
  cashier: "Кассир столовой",
  plan: "Пробный период · 23 дня",
  vatRateBp: 0,
};

export type Period = "today" | "week" | "month";

// псевдорандом с фиксированным сидом, чтобы цифры не прыгали между отрисовками
function noise(i: number, seed: number): number {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function revenueSeries(period: Period) {
  if (period === "today") {
    // учебный день: пик на большой перемене и в обед, после 16:00 почти никого
    const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
    const shape = [0.35, 0.5, 0.9, 0.6, 1.25, 1.1, 0.55, 0.45, 0.3, 0.15];
    return hours.map((h, i) => ({
      label: h + ":00",
      current: i <= 6 ? Math.round(shape[i]! * (26000 + noise(i, 1) * 8000)) * T : null,
      previous: Math.round(shape[i]! * (24000 + noise(i, 2) * 7000)) * T,
    }));
  }
  const n = period === "week" ? 7 : 30;
  const days = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];
  return Array.from({ length: n }, (_, i) => {
    // суббота короткий день, в воскресенье закрыто
    const day = i % 7 === 5 ? 0.45 : i % 7 === 6 ? 0 : 1;
    return {
      label: period === "week" ? days[i]! : String(i + 1),
      current: Math.round(day * (172000 + noise(i, 3) * 40000 + i * 900)) * T,
      previous: Math.round(day * (160000 + noise(i, 4) * 36000)) * T,
    };
  });
}

export function hourlySeries() {
  const shape = [0.3, 0.45, 0.95, 0.6, 1.3, 1.1, 0.5, 0.4, 0.25, 0.1];
  return shape.map((s, i) => ({ hour: String(8 + i), receipts: Math.round(s * 38 + noise(i, 5) * 5) }));
}

// демо-карта: будни ровнее, пятница и суббота заметно живее, пик обычно ближе к вечеру
export function heatmapSeries() {
  const weekday = [0.8, 0.9, 1, 1.05, 1.3, 1.5, 1.1]; // ПН..ВС
  const hour = [0, 0, 0, 0, 0, 0, 0, 0.3, 0.6, 0.9, 1.0, 1.1, 1.6, 1.2, 0.9, 0.8, 0.9, 1.3, 1.6, 1.4, 0.9, 0.5, 0.2, 0];
  const cells: { dow: number; hour: number; receipts: number }[] = [];
  for (let d = 0; d < 7; d++) {
    for (let h = 7; h < 24; h++) {
      const jitter = noise(d * 24 + h, 7);
      cells.push({ dow: (d + 1) % 7, hour: h, receipts: Math.max(0, Math.round(hour[h]! * weekday[d]! * 9 + jitter * 4 - 1)) });
    }
  }
  return { days: 28, cells };
}

export function kpis(period: Period) {
  const k = period === "today" ? 1 : period === "week" ? 5.6 : 23.8;
  const revenue = Math.round(186_400 * k) * T;
  const receipts = Math.round(214 * k);
  const margin = Math.round(revenue * 0.38);
  return {
    revenue: { value: revenue, delta: period === "month" ? 0.041 : 0.057 },
    receipts: { value: receipts, delta: 0.036 },
    avg: { value: Math.round(revenue / receipts), delta: 0.021 },
    margin: { value: margin, ratio: 0.38, delta: 0.008 },
  };
}

export function topProducts(period: Period) {
  const k = period === "today" ? 1 : period === "week" ? 6 : 26;
  const picks = [1, 13, 8, 9, 4, 14, 2];
  return picks.map((id, i) => {
    const prod = PRODUCTS.find((x) => x.id === String(id))!;
    const qty = Math.round((46 - i * 5 + noise(i, 6) * 4) * k);
    return { name: prod.name, qty, revenue: qty * prod.price, margin: (prod.price - prod.cost) / prod.price };
  });
}

// сотрудники выдуманные
export const STAFF_SALES = [
  { name: "Кассир столовой", role: "Кассир", share: 0.52 },
  { name: "Кассир буфета", role: "Кассир", share: 0.31 },
  { name: "Заведующая столовой", role: "Администратор", share: 0.12 },
  { name: "Студент-практикант", role: "Кассир", share: 0.05 },
];

export const BRANCH_SALES = [
  { name: "Учебный корпус, пр. Абая, 35", share: 0.71 },
  { name: "Буфет общежития", share: 0.29 },
];

export const PAYMENT_SHARES = [
  { name: "Kaspi QR", share: 0.62 },
  { name: "Наличные", share: 0.24 },
  { name: "Карта", share: 0.14 },
];

export const ATTENTION = [
  { tone: "bad" as const, text: "Булочка с повидлом закончилась", meta: "Учебный корпус" },
  { tone: "warn" as const, text: "4 товара ниже минимального остатка", meta: "Склад" },
  { tone: "warn" as const, text: "Заказ на выпускной вечер: предоплата не внесена", meta: "Заказы" },
  { tone: "info" as const, text: "2 чека ждут отправки в ОФД", meta: "Буфет общежития" },
];
