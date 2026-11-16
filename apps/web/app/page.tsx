import Link from "next/link";
import { ArrowRight, Check, Minus } from "lucide-react";
import { PLANS, TRIAL_DAYS, type Feature } from "@kassa/shared";
import { cn, formatMoney } from "@kassa/ui";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";

/** Скриншот интерфейса: светлый и тёмный вариант переключаются вместе с темой. */
function Shot({ name, alt, width, height, priority }: { name: string; alt: string; width: number; height: number; priority?: boolean }) {
  const common = { alt, width, height, loading: priority ? ("eager" as const) : ("lazy" as const), className: "h-auto w-full" };
  return (
    <div className="overflow-hidden rounded-lg border border-line-strong bg-surface">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/screens/${name}-light.png`} {...common} className={cn(common.className, "dark:hidden")} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/screens/${name}-dark.png`} {...common} alt="" className={cn(common.className, "hidden dark:block")} />
    </div>
  );
}

const cta = "inline-flex h-12 items-center justify-center gap-2 rounded-md px-5 text-md font-medium transition-colors duration-150";

const FACTS = [
  ["0 ₸", "касса, склад и клиенты на бесплатном тарифе — без срока"],
  [`${TRIAL_DAYS} дней`, "все функции на пробном периоде, карта не нужна"],
  ["3 языка", "қазақша, русский и English в интерфейсе и чеках"],
  ["Офлайн", "продажи идут без интернета и досылаются сами"],
];

const CHAPTERS = [
  {
    n: "01",
    id: "pos",
    title: "Касса, за которой не думают",
    lead: "Сканер, поиск или касание — товар в чеке. Оплата наличными, картой, Kaspi QR или частями. Всё важное — под рукой, на клавишах F2–F9 или под большим пальцем.",
    points: [
      ["Смены и отчёты", "Открытие и закрытие, X- и Z-отчёт, внесение и изъятие наличных."],
      ["Отложенные чеки", "Покупатель отошёл — чек ждёт, очередь не стоит."],
      ["Чек покупателю", "Печать, WhatsApp, SMS или почта — с QR-кодом для проверки."],
    ],
    shot: "pos-pay",
    alt: "Окно оплаты: сумма, способ оплаты, полученные наличные и сдача",
  },
  {
    n: "02",
    id: "stock",
    title: "Склад, который сходится",
    lead: "Каждая продажа списывает товар, каждый приход пересчитывает себестоимость. Вы видите, сколько осталось, сколько это стоит и что пора заказать.",
    points: [
      ["Приход, перемещение, списание", "Между складами и филиалами, с историей каждого движения."],
      ["Ревизия с телефона", "Сканируете полку камерой — расхождения считаются сами."],
      ["Минимальные остатки", "Уведомление приходит раньше, чем товар закончится."],
    ],
    shot: "stock",
    alt: "Таблица остатков: себестоимость, цена, наценка, предупреждения о низком остатке",
  },
  {
    n: "03",
    id: "reports",
    title: "Цифры без бухгалтера",
    lead: "Выручка, средний чек и маржа — на одном экране и в реальном времени. По часам, сотрудникам и точкам. Любую таблицу можно выгрузить в Excel.",
    points: [
      ["Маржа, а не только выручка", "Себестоимость считается по FIFO или по средней — на ваш выбор."],
      ["ABC-анализ", "Какие товары кормят магазин, а какие занимают полку."],
      ["Вся сеть сразу", "Сводка по филиалам и каждый филиал отдельно."],
    ],
    shot: "dashboard",
    alt: "Обзор: выручка, средний чек, маржа, график по часам и топ товаров",
  },
];

const MODULES = [
  ["Закупки", "Заявки, заказы поставщикам и взаиморасчёты."],
  ["Заказы и сервис", "Мастерским и сервисным центрам: статусы, сроки, запчасти, предоплата."],
  ["Клиенты", "История покупок, бонусы, скидочные карты и SMS-рассылки по сегментам."],
  ["Деньги", "Кассы и счета, статьи доходов и расходов, отчёт о движении денег."],
  ["Документы", "Счета, накладные, акты, ЭСФ и СНТ. Свои шаблоны печатных форм."],
  ["Сотрудники", "Роли и права на каждое действие, журнал изменений, расчёт зарплаты."],
  ["Филиалы", "У каждой точки свои склады, кассы и люди. Цены — общие или свои."],
  ["Интеграции", "SMS, телефония, эквайринг, открытый API и вебхуки."],
];

const PLAN_NOTE: Record<string, string> = {
  FREE: "Для одной точки. Без срока и без карты.",
  STANDARD: "Для магазина или мастерской с командой.",
  UNLIMITED: "Для сети и для тех, кому нужен API.",
};

const BASE_FEATURES = ["Онлайн-касса и смены", "Склад и остатки", "Клиенты и бонусы", "Деньги и базовые отчёты", "Мобильное приложение и офлайн"];

const PAID_FEATURES: [Feature, string][] = [
  ["purchasing", "Закупки и поставщики"],
  ["serviceOrders", "Заказы и сервис"],
  ["edo", "ЭСФ, СНТ и печатные формы"],
  ["smsCampaigns", "SMS-рассылки"],
  ["payroll", "Расчёт зарплаты"],
  ["abc", "ABC-анализ и экспорт"],
  ["publicApi", "Открытый API и вебхуки"],
  ["telephony", "IP-телефония"],
];

const limit = (n: number | null, one: string, few: string, many: string) => {
  if (n === null) return `${many[0]!.toUpperCase()}${many.slice(1)} — без ограничений`;
  const word = n === 1 ? one : n < 5 ? few : many;
  return `${n} ${word}`;
};

const FAQ = [
  [
    "Касса фискальная? Чеки уходят в ОФД?",
    "Kassa передаёт чеки оператору фискальных данных через единый адаптер. Сейчас подключён тестовый ОФД: он возвращает фискальный признак и QR-код, но чеки не попадают в КГД. Подключение ТрансТелеком и Казахтелеком — следующий шаг, для него не потребуется менять кассу.",
  ],
  [
    "Что будет, когда закончится пробный период?",
    "Ничего не пропадёт. Аккаунт перейдёт на бесплатный тариф: 2 сотрудника, 2 кассы, 1 филиал. Всё, что сверх лимита, останется видимым, но закроется для изменений — пока вы не выберете платный тариф.",
  ],
  [
    "Работает ли касса без интернета?",
    "Да, в мобильном приложении. Каталог и цены хранятся на устройстве, чеки пробиваются как обычно и отправляются на сервер, когда связь вернётся. Повторная отправка не создаёт дублей.",
  ],
  [
    "Нужно ли покупать оборудование?",
    "Нет. Достаточно телефона, планшета или компьютера. Камера телефона работает как сканер штрихкодов. Сканер и принтер чеков можно подключить, если они у вас есть.",
  ],
  [
    "Мои данные видят другие компании?",
    "Нет. Данные каждой организации изолированы на уровне базы данных, а внутри компании каждый сотрудник видит только то, что разрешает его роль.",
  ],
];

export default function Landing() {
  return (
    <div className="bg-bg">
      <header className="sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-8 text-base text-ink-2 md:flex">
            <a href="#pos" className="transition-colors duration-150 hover:text-ink">Возможности</a>
            <a href="#pricing" className="transition-colors duration-150 hover:text-ink">Тарифы</a>
            <a href="#faq" className="transition-colors duration-150 hover:text-ink">Вопросы</a>
            <Link href="/design" className="transition-colors duration-150 hover:text-ink">Дизайн-система</Link>
          </nav>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Link href="/login" className="hidden h-10 items-center px-3 text-base font-medium text-ink-2 transition-colors duration-150 hover:text-ink sm:flex">
              Войти
            </Link>
            <Link href="/login" className="flex h-10 items-center rounded-md bg-accent px-4 text-base font-medium text-on-accent transition-colors duration-150 hover:bg-accent-hover">
              Начать бесплатно
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] px-4 sm:px-8">
        {/* Первый экран */}
        <section className="pt-16 pb-12 sm:pt-24">
          <p className="text-base text-ink-2">Онлайн-касса и учёт для малого бизнеса Казахстана</p>
          <h1 className="mt-4 max-w-[14ch] text-2xl font-semibold tracking-tight text-ink sm:text-3xl lg:text-4xl">
            Касса, склад и&nbsp;деньги. Без&nbsp;лишнего шума.
          </h1>
          <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
            <p className="max-w-[52ch] text-md text-ink-2 sm:text-lg">
              Kassa заменяет кассовый аппарат, складскую таблицу и тетрадь с долгами. Работает в браузере и на телефоне, продаёт без интернета и показывает, сколько вы на самом деле зарабатываете.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link href="/login" className={cn(cta, "bg-accent text-on-accent hover:bg-accent-hover")}>
                Начать бесплатно
                <ArrowRight size={18} />
              </Link>
              <Link href="/dashboard" className={cn(cta, "border border-line-strong bg-surface text-ink hover:bg-sunken")}>
                Посмотреть кабинет
              </Link>
            </div>
          </div>
        </section>

        <Shot name="pos" alt="Экран кассы Kassa" width={2880} height={1800} priority />

        {/* Факты */}
        <section className="grid grid-cols-2 border-b border-line-strong py-10 lg:grid-cols-4">
          {FACTS.map(([big, small], i) => (
            <div key={big} className={cn("py-4 pr-6", i % 2 === 1 && "border-l border-line pl-6", i >= 2 && "lg:border-l lg:border-line lg:pl-6", i === 2 && "max-lg:border-l-0 max-lg:pl-0")}>
              <p className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{big}</p>
              <p className="mt-2 max-w-[24ch] text-base text-ink-2">{small}</p>
            </div>
          ))}
        </section>

        {/* Главы */}
        {CHAPTERS.map((c) => (
          <section key={c.id} id={c.id} className="scroll-mt-20 border-b border-line-strong py-16 sm:py-24">
            <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
              <div>
                <p className="code text-base text-ink-3">{c.n}</p>
                <h2 className="mt-3 max-w-[16ch] text-xl font-semibold tracking-tight text-ink sm:text-2xl">{c.title}</h2>
                <p className="mt-5 max-w-[46ch] text-md text-ink-2">{c.lead}</p>
              </div>
              <dl className="self-end">
                {c.points.map(([t, d]) => (
                  <div key={t} className="grid gap-1 border-t border-line py-4 sm:grid-cols-[220px_1fr] sm:gap-6">
                    <dt className="text-base font-medium text-ink">{t}</dt>
                    <dd className="text-base text-ink-2">{d}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="mt-12">
              <Shot name={c.shot} alt={c.alt} width={2880} height={1800} />
            </div>
          </section>
        ))}

        {/* Телефон */}
        <section className="grid items-center gap-10 border-b border-line-strong py-16 sm:py-24 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div>
            <p className="code text-base text-ink-3">04</p>
            <h2 className="mt-3 max-w-[18ch] text-xl font-semibold tracking-tight text-ink sm:text-2xl">Вся касса — в одной руке</h2>
            <p className="mt-5 max-w-[48ch] text-md text-ink-2">
              Приложение для Android и iPhone. Итог и кнопка оплаты — внизу, под большим пальцем. Камера считывает штрихкоды. Пропал интернет — продажи продолжаются.
            </p>
            <dl className="mt-8">
              {[
                ["Касса", "Те же чеки, смены и скидки, что и на компьютере."],
                ["Ревизия", "Пересчёт товара со сканером в руке, прямо у полки."],
                ["Для владельца", "Выручка и остатки по всем точкам — где бы вы ни были."],
              ].map(([t, d]) => (
                <div key={t} className="grid gap-1 border-t border-line py-4 sm:grid-cols-[160px_1fr] sm:gap-6">
                  <dt className="text-base font-medium text-ink">{t}</dt>
                  <dd className="text-base text-ink-2">{d}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="mx-auto w-full max-w-[320px]">
            <Shot name="mobile" alt="Чек на экране телефона: позиции, итог и кнопка оплаты" width={780} height={1600} />
          </div>
        </section>

        {/* Остальные модули */}
        <section className="border-b border-line-strong py-16 sm:py-24">
          <h2 className="max-w-[20ch] text-xl font-semibold tracking-tight text-ink sm:text-2xl">И всё остальное, что нужно бизнесу</h2>
          <ol className="mt-10 grid gap-x-16 md:grid-cols-2">
            {MODULES.map(([t, d], i) => (
              <li key={t} className="grid grid-cols-[40px_1fr] gap-x-2 border-t border-line py-5">
                <span className="code text-sm text-ink-3">{String(i + 5).padStart(2, "0")}</span>
                <div>
                  <p className="text-md font-medium text-ink">{t}</p>
                  <p className="mt-1 text-base text-ink-2">{d}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Тарифы */}
        <section id="pricing" className="scroll-mt-20 border-b border-line-strong py-16 sm:py-24">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">Честные тарифы</h2>
            <p className="max-w-[52ch] self-end text-md text-ink-2">
              Первые {TRIAL_DAYS} дней открыто всё. Потом — бесплатный тариф или тот, который выберете. Без платы за подключение, без договора на год, без звонков менеджера.
            </p>
          </div>

          <div className="mt-12 grid border-t border-line-strong lg:grid-cols-3">
            {PLANS.map((plan, i) => (
              <div key={plan.code} className={cn("flex flex-col py-8 lg:px-8", i === 0 && "lg:pl-0", i === PLANS.length - 1 && "lg:pr-0", i > 0 && "border-t border-line lg:border-t-0 lg:border-l")}>
                <h3 className="text-md font-semibold text-ink">{plan.name}</h3>
                <p className="mt-1 text-base text-ink-2">{PLAN_NOTE[plan.code]}</p>
                <p className="mt-6 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tracking-tight text-ink">{formatMoney(plan.priceMonthly)}</span>
                  <span className="text-base text-ink-3">{plan.priceMonthly ? "в месяц" : "навсегда"}</span>
                </p>
                <Link
                  href="/login"
                  className={cn(cta, "mt-6 h-11 text-base", plan.code === "STANDARD" ? "bg-accent text-on-accent hover:bg-accent-hover" : "border border-line-strong bg-surface text-ink hover:bg-sunken")}
                >
                  {plan.priceMonthly ? `Попробовать ${TRIAL_DAYS} дней` : "Начать бесплатно"}
                </Link>

                <ul className="mt-8 flex flex-col gap-2 border-t border-line pt-6 text-base text-ink">
                  <li>{limit(plan.maxEmployees, "сотрудник", "сотрудника", "сотрудников")}</li>
                  <li>{limit(plan.maxRegisters, "касса", "кассы", "касс")}</li>
                  <li>{limit(plan.maxBranches, "филиал", "филиала", "филиалов")}</li>
                </ul>

                <ul className="mt-6 flex flex-col gap-2 border-t border-line pt-6 text-base">
                  {i === 0 &&
                    BASE_FEATURES.map((f) => (
                      <li key={f} className="flex items-start gap-3 text-ink">
                        <Check size={16} className="mt-0.5 text-accent-ink" />
                        {f}
                      </li>
                    ))}
                  {i > 0 && <li className="mb-1 text-ink-2">Всё из тарифа «{PLANS[i - 1]!.name}» и:</li>}
                  {PAID_FEATURES.filter(([code]) => (i === 0 ? false : plan.features.includes(code) && !PLANS[i - 1]!.features.includes(code))).map(([code, label]) => (
                    <li key={code} className="flex items-start gap-3 text-ink">
                      <Check size={16} className="mt-0.5 text-accent-ink" />
                      {label}
                    </li>
                  ))}
                  {i === 1 &&
                    PAID_FEATURES.filter(([code]) => !plan.features.includes(code)).map(([code, label]) => (
                      <li key={code} className="flex items-start gap-3 text-ink-3">
                        <Minus size={16} className="mt-0.5" />
                        {label}
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
          <p className="mt-2 border-t border-line pt-6 text-base text-ink-3">Цены указаны с НДС. Перейти на бесплатный тариф можно в любой момент — данные сохранятся.</p>
        </section>

        {/* Вопросы */}
        <section id="faq" className="scroll-mt-20 grid gap-10 py-16 sm:py-24 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
          <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">Вопросы, которые задают первыми</h2>
          <div className="border-b border-line">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group border-t border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-md font-medium text-ink [&::-webkit-details-marker]:hidden">
                  {q}
                  <span className="relative size-4 shrink-0 text-ink-3" aria-hidden>
                    <span className="absolute top-1/2 left-0 h-px w-4 bg-current" />
                    <span className="absolute top-0 left-1/2 h-4 w-px bg-current transition-transform duration-150 group-open:rotate-90" />
                  </span>
                </summary>
                <p className="max-w-[62ch] pb-6 text-base text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      {/* Финал */}
      <section className="border-t border-line-strong bg-surface">
        <div className="mx-auto flex max-w-[1200px] flex-col items-start justify-between gap-8 px-4 py-16 sm:px-8 lg:flex-row lg:items-end">
          <h2 className="max-w-[18ch] text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Первый чек — через пять минут.</h2>
          <div className="flex flex-col items-start gap-3">
            <Link href="/login" className={cn(cta, "h-14 bg-accent px-6 text-on-accent hover:bg-accent-hover")}>
              Начать бесплатно
              <ArrowRight size={18} />
            </Link>
            <p className="text-sm text-ink-3">Регистрация по почте. Карта не нужна.</p>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-col justify-between gap-6 px-4 py-10 text-sm text-ink-3 sm:flex-row sm:items-center sm:px-8">
          <div className="flex items-center gap-4">
            <Logo />
            <span>Дипломный проект, 2026</span>
          </div>
          <nav className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/pos" className="hover:text-ink">Касса</Link>
            <Link href="/dashboard" className="hover:text-ink">Кабинет</Link>
            <Link href="/stock" className="hover:text-ink">Склад</Link>
            <Link href="/design" className="hover:text-ink">Дизайн-система</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
