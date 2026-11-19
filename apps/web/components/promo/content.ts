import { PLANS, TRIAL_DAYS } from "@kassa/shared";

/**
 * Тексты, ссылки и цифры рекламных баннеров главной страницы — редактируйте здесь.
 * Все утверждения соответствуют тому, что реально умеет Kassa; цены берутся из тарифов (packages/shared/src/plans.ts).
 */

const standard = PLANS.find((p) => p.code === "STANDARD")!;
/** «4 990 ₸» с неразрывными пробелами: число и знак тенге не разрываются переносом. */
const tenge = (tiyn: number) => `${(tiyn / 100).toLocaleString("ru-RU")} ₸`;

export type PromoLink = { label: string; href: string };

export const PROMO = {
  /** Пауза между слайдами, мс. */
  interval: 6000,
  hero: {
    eyebrow: "Онлайн-касса и учёт для малого бизнеса Казахстана",
    title: "Касса, склад и деньги. Без лишнего шума.",
    text: "Kassa заменяет кассовый аппарат, складскую таблицу и тетрадь с долгами. Работает в браузере на любом устройстве и показывает, сколько вы на самом деле зарабатываете.",
    primary: { label: "Начать бесплатно", href: "/login" } as PromoLink,
    secondary: { label: "Посмотреть кабинет", href: "/dashboard" } as PromoLink,
    badges: ["Наличные, карта, Kaspi QR", "Смены и Z-отчёт", "Бонусы покупателям"],
  },
  features: {
    eyebrow: "Обзор в реальном времени",
    title: "Видно, сколько вы зарабатываете",
    text: "Выручка, средний чек и маржа обновляются после каждого чека. Склад, закупки, возвраты и клиенты — в одном кабинете.",
    primary: { label: "Возможности", href: "#pos" } as PromoLink,
    points: ["Маржа по себестоимости", "Остатки и минимумы", "Чеки по часам и сотрудникам"],
  },
  integrations: {
    eyebrow: "Всё связано",
    title: "Один чек двигает склад, деньги и бонусы",
    text: "Продажа списывает товар, пополняет кассу и начисляет бонусы. Штрихкоды — из Национального каталога, на вопросы отвечает ИИ-помощник.",
    primary: { label: "Как это устроено", href: "#stock" } as PromoLink,
  },
  cta: {
    eyebrow: `${TRIAL_DAYS} дней — все функции`,
    title: "Первый чек — через пять минут",
    text: `Бесплатный тариф без срока. ${TRIAL_DAYS} дней открыто всё, карта не нужна. Тариф «${standard.name}» — ${tenge(standard.priceMonthly)} в месяц.`,
    primary: { label: "Начать бесплатно", href: "/login" } as PromoLink,
    secondary: { label: "Тарифы", href: "#pricing" } as PromoLink,
    chips: ["0 ₸ навсегда", `${TRIAL_DAYS} дней всё включено`, `${standard.name} — ${tenge(standard.priceMonthly)}/мес`],
  },
} as const;
