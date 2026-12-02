import Link from "next/link";
import QRCode from "qrcode";
import { ArrowRight, Check, Download, Minus } from "lucide-react";
import { PLANS, TRIAL_DAYS, type Feature } from "@kassa/shared";
import { cn, formatMoney } from "@kassa/ui";
import { Logo } from "@/components/logo";
import { PlanCalculator } from "@/components/plan-calculator";
import { PromoSlider } from "@/components/promo/promo-slider";
import { ThemeToggle } from "@/components/theme-toggle";

// скрин интерфейса, светлый/тёмный переключается вместе с темой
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

// apk лежит на сервере отдельно от сайта, nginx отдаёт его сам
const SITE_HOST = "kassa-kz.site";
const APK_PATH = "/download/kassa.apk";
const apkQrPromise = QRCode.toString(`https://${SITE_HOST}${APK_PATH}`, { type: "svg", margin: 0, color: { dark: "#111111", light: "#ffffff" } });

const cta ="inline-flex h-12 items-center justify-center gap-2 rounded-md px-5 text-md font-medium transition-colors duration-150";

const FACTS = [
  ["0 ₸", "касса, склад и клиенты на бесплатном тарифе — без срока"],
  [`${TRIAL_DAYS} дней`, "доступные функции на пробном периоде, карта не нужна"],
  ["Русский", "интерфейс кассы и кабинета"],
  ["В браузере", "для работы требуется интернет"],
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
      ["Чек покупателю", "Печать 58/80 мм и отправка на почту. Сейчас используется тестовый ОФД."],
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
      ["Приход и списание", "Учёт поступлений и списаний с историей документов."],
      ["Ревизия", "Укажите фактическое количество — система рассчитает расхождения."],
      ["Минимальные остатки", "Товары ниже минимального остатка выделены в списке."],
    ],
    shot: "stock",
    alt: "Таблица остатков: себестоимость, цена, наценка, предупреждения о низком остатке",
  },
  {
    n: "03",
    id: "reports",
    title: "Цифры без бухгалтера",
    lead: "Выручка, средний чек и маржа — в разделе «Обзор». Продажи по часам, сотрудникам и товарам.",
    points: [
      ["Маржа, а не только выручка", "Себестоимость считается по FIFO или по средней — на ваш выбор."],
      ["Топ товаров", "Посмотрите, что продаётся чаще всего."],
      ["Продажи за период", "Обзор за сегодня, неделю и месяц."],
    ],
    shot: "dashboard",
    alt: "Обзор: выручка, средний чек, маржа, график по часам и топ товаров",
  },
];

const MODULES = [
  ["Закупки", "Заявки, заказы поставщикам и взаиморасчёты."],
  ["Заказы и сервис", "Приём в ремонт, статусы, работы и запчасти, предоплата и выдача с чеком."],
  ["Клиенты", "История покупок, бонусы и персональные скидки."],
  ["Деньги", "Счета, приход и расход, отчёт о движении денег."],
  ["Документы", "Счета, накладные и акты для печати. Данные для ЭСФ и СНТ."],
  ["Сотрудники и зарплата", "Роли, права, приглашения, журнал изменений и расчёт зарплаты: оклад + процент с продаж."],
  ["Филиалы", "Филиалы и доступ сотрудников к своим точкам."],
  ["Интеграции", "SMS-рассылки через Mobizon, IP-телефония, открытый API и вебхуки."],
];

const PLAN_NOTE: Record<string, string> = {
  FREE: "Для одной точки. Без срока и без карты.",
  STANDARD: "Для магазина или мастерской с командой.",
  UNLIMITED: "Для сети с расширенными лимитами.",
};

const BASE_FEATURES = ["Онлайн-касса и смены", "Склад и остатки", "Клиенты и бонусы", "Обзор продаж"];

const PAID_FEATURES: [Feature, string][] = [
  ["purchasing", "Закупки и поставщики"],
  ["serviceOrders", "Заказы и сервис"],
  ["edo", "Счета, накладные, акты; данные для ЭСФ и СНТ"],
  ["smsCampaigns", "SMS-рассылки"],
  ["payroll", "Расчёт зарплаты"],
  ["abc", "ABC-анализ и выгрузка в Excel"],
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
    "В мобильном приложении — да: без связи чек сохраняется на телефоне и сам отправляется, когда интернет вернётся. Веб-касса в браузере работает только онлайн.",
  ],
  [
    "Нужно ли покупать оборудование?",
    "Для начала достаточно браузера на компьютере или планшете. Печать доступна через системный диалог браузера; поддержка принтера зависит от его драйвера.",
  ],
  [
    "Мои данные видят другие компании?",
    "API ограничивает доступ данными вашей организации. Внутри компании доступ определяется ролью и филиалами сотрудника.",
  ],
];

export default async function Landing() {
  const apkQr = (await apkQrPromise).replace("<svg ", '<svg width="104" height="104" ');
  return (
    <div className="bg-bg">
      <header className="sticky top-0 z-40 border-b border-line bg-bg">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-4 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-8 text-base text-ink-2 md:flex">
            <a href="#pos" className="transition-colors duration-150 hover:text-ink">Возможности</a>
            <a href="#app" className="transition-colors duration-150 hover:text-ink">Приложение</a>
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
        {/* первый экран: анимированные баннеры (тексты и ссылки в components/promo/content.ts) */}
        <div className="pt-6 sm:pt-10">
          <PromoSlider />
        </div>

        {/* факты */}
        <section className="grid grid-cols-2 border-b border-line-strong py-10 lg:grid-cols-4">
          {FACTS.map(([big, small], i) => (
            <div key={big} className={cn("py-4 pr-6", i % 2 === 1 && "border-l border-line pl-6", i >= 2 && "lg:border-l lg:border-line lg:pl-6", i === 2 && "max-lg:border-l-0 max-lg:pl-0")}>
              <p className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{big}</p>
              <p className="mt-2 max-w-[24ch] text-base text-ink-2">{small}</p>
            </div>
          ))}
        </section>

        {/* главы */}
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

        {/* телефон */}
        <section id="app" className="grid scroll-mt-20 items-center gap-10 border-b border-line-strong py-16 sm:py-24 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-16">
          <div>
            <p className="code text-base text-ink-3">04</p>
            <h2 className="mt-3 max-w-[18ch] text-xl font-semibold tracking-tight text-ink sm:text-2xl">Касса в телефоне</h2>
            <p className="mt-5 max-w-[48ch] text-md text-ink-2">
              Приложение для Android: касса, склад со сканером на камере и обзор для владельца. Работает с тем же аккаунтом, что и сайт.
            </p>
            <dl className="mt-8">
              {[
                ["Касса", "Те же чеки, смены и скидки, что и на компьютере. Пропал интернет — чек уйдёт позже."],
                ["Склад", "Товары, приход, списание и ревизия со сканером в руке, прямо у полки."],
                ["Для владельца", "Выручка и остатки по всем точкам — где бы вы ни были."],
              ].map(([t, d]) => (
                <div key={t} className="grid gap-1 border-t border-line py-4 sm:grid-cols-[160px_1fr] sm:gap-6">
                  <dt className="text-base font-medium text-ink">{t}</dt>
                  <dd className="text-base text-ink-2">{d}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-8 flex flex-col gap-5 rounded-lg border border-line-strong bg-surface p-5 sm:flex-row sm:items-center">
              {/* QR — чтобы с компа навести телефон и сразу скачать */}
              <div className="hidden shrink-0 rounded-md bg-white p-2 sm:block" aria-hidden dangerouslySetInnerHTML={{ __html: apkQr }} style={{ width: 120, height: 120 }} />
              <div className="min-w-0">
                <a href={APK_PATH} download className={cn(cta, "bg-accent text-on-accent hover:bg-accent-hover")}>
                  <Download size={18} />
                  Скачать для Android
                </a>
                <p className="mt-3 text-sm text-ink-3">Файл APK, 112 МБ. Android может спросить разрешение на установку из браузера — это нормально. Сервер уже настроен — просто войдите той же почтой, что и на сайте.</p>
                <p className="mt-1 hidden text-sm text-ink-3 sm:block">Или наведите камеру телефона на QR-код.</p>
              </div>
            </div>
          </div>
          <div className="mx-auto w-full max-w-[320px]">
            <Shot name="mobile" alt="Чек на экране телефона: позиции, итог и кнопка оплаты" width={780} height={1600} />
          </div>
        </section>

        {/* остальные модули */}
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

        {/* тарифы */}
        <section id="pricing" className="scroll-mt-20 border-b border-line-strong py-16 sm:py-24">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">Честные тарифы</h2>
            <p className="max-w-[52ch] self-end text-md text-ink-2">
              Первые {TRIAL_DAYS} дней доступны реализованные функции расширенного тарифа. Потом — бесплатный тариф или тот, который выберете. Без платы за подключение, без договора на год, без звонков менеджера.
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
          <PlanCalculator features={PAID_FEATURES} />
          <p className="mt-8 border-t border-line pt-6 text-base text-ink-3">Пока все тарифы бесплатные — оплату подключим позже и заранее предупредим. Отправка ЭСФ и СНТ в ИС ЭСФ и настоящий ОФД появятся после подключения к государственным системам.</p>
        </section>

        {/* вопросы */}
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

      {/* финал */}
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
            <span>© 2026 Kassa · Костанай</span>
          </div>
          <nav className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/pos" className="hover:text-ink">Касса</Link>
            <Link href="/dashboard" className="hover:text-ink">Кабинет</Link>
            <Link href="/stock" className="hover:text-ink">Склад</Link>
            <Link href="/terms" className="hover:text-ink">Пользовательское соглашение</Link>
            <Link href="/privacy" className="hover:text-ink">Политика конфиденциальности</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
