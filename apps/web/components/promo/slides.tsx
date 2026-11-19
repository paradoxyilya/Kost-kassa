"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, BarChart3, Barcode, Bot, Check, Gift, Package, QrCode, Receipt, ScanLine, TrendingUp, Truck, Wallet } from "lucide-react";
import { PROMO, type PromoLink } from "./content";
import s from "./promo.module.css";

/** Состояние слайда: активен ли он и идут ли анимации (слайдер на экране, вкладка видна, движение разрешено). */
export const SlideState = createContext({ active: false, running: false });

type Vars = CSSProperties & Record<`--${string}`, string | number>;
const v = (o: Record<string, string | number>) => o as Vars;

// ───────── Общие детали ─────────

function Background({ warm, grid }: { warm?: boolean; grid?: boolean }) {
  return (
    <>
      <div className={`${s.bg} ${warm ? s.bgWarm : ""}`} aria-hidden />
      <div className={s.light} style={{ top: "-20%", right: "-10%" }} aria-hidden />
      <div className={`${s.light} ${s.lightB}`} style={{ bottom: "-30%", left: "-15%" }} aria-hidden />
      {grid && <div className={s.grid} aria-hidden />}
      <div className={s.particles} aria-hidden>
        {PARTICLES.map((p, i) => (
          <i key={i} style={v({ left: p[0], bottom: p[1], "--s": `${p[2]}px`, "--t": `${p[3]}s`, "--d": `${p[4]}s`, "--x": `${p[5]}px` })} />
        ))}
      </div>
    </>
  );
}

// [left, bottom, size, duration, delay, drift] — фиксированные значения: одинаково на сервере и в браузере.
const PARTICLES: [string, string, number, number, number, number][] = [
  ["8%", "10%", 3, 13, 0, 18],
  ["22%", "4%", 4, 16, 3, -12],
  ["41%", "12%", 2, 11, 6, 24],
  ["58%", "6%", 3, 14, 1.5, -20],
  ["71%", "16%", 4, 18, 4.5, 10],
  ["86%", "8%", 2, 12, 7, -16],
  ["94%", "20%", 3, 15, 2.5, 14],
];

function CtaLink({ link, primary, onGlow }: { link: PromoLink; primary?: boolean; onGlow?: boolean }) {
  const ref = useRef<HTMLAnchorElement>(null);
  // Подсветка следует за курсором: пишем координаты в CSS-переменные напрямую, без перерисовки React.
  const move = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el || !onGlow) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return (
    <Link ref={ref} href={link.href} onPointerMove={move} className={`${s.btn} ${primary ? s.btnPrimary : s.btnGhost}`}>
      {link.label}
      {primary && <ArrowRight size={18} aria-hidden />}
    </Link>
  );
}

function Copy({ eyebrow, title, text, children, as = "h2" }: { eyebrow: string; title: ReactNode; text: string; children?: ReactNode; as?: "h1" | "h2" }) {
  const H = as;
  return (
    <div className={s.copy}>
      <p className={`${s.eyebrow} ${s.reveal}`} style={v({ "--d": "0ms" })}>
        {eyebrow}
      </p>
      <H className={`${s.title} ${s.reveal}`} style={v({ "--d": "90ms" })}>
        {title}
      </H>
      <p className={`${s.text} ${s.reveal}`} style={v({ "--d": "180ms" })}>
        {text}
      </p>
      {children}
    </div>
  );
}

function Card({ icon, children, pos, from, delay, bob = 0, className = "" }: { icon: ReactNode; children: ReactNode; pos: CSSProperties; from: [number, number]; delay: number; bob?: number; className?: string }) {
  return (
    <div className={`${s.cardSlot} ${className}`} style={v({ ...(pos as Record<string, string>), "--fx": `${from[0]}px`, "--fy": `${from[1]}px`, "--d": `${delay}ms` })}>
      <div className={s.card} style={v({ "--b": `${bob}s` })}>
        <span className={s.cardIcon}>{icon}</span>
        <span>{children}</span>
      </div>
    </div>
  );
}

function Phone({ children }: { children: ReactNode }) {
  return (
    <div className={s.phone}>
      <span className={s.notch} aria-hidden />
      <div className={s.screen}>{children}</div>
    </div>
  );
}

/** Плавный счётчик: считает до значения, пока слайд активен. */
function useCountTo(target: number, ms = 1100) {
  const { active, running } = useContext(SlideState);
  const [val, setVal] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (!active || !running) {
      setVal(target);
      from.current = target;
      return;
    }
    let raf = 0;
    const start = performance.now();
    const a = from.current === target ? Math.round(target * 0.6) : from.current;
    const tick = (now: number) => {
      const k = Math.min((now - start) / ms, 1);
      const eased = 1 - Math.pow(1 - k, 3);
      setVal(Math.round(a + (target - a) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, running, ms]);
  return val;
}

/** Перебирает значения раз в period мс — только на активном слайде. */
function useCycle<T>(values: readonly T[], period: number) {
  const { active, running } = useContext(SlideState);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active || !running) return;
    const t = setInterval(() => setI((x) => (x + 1) % values.length), period);
    return () => clearInterval(t);
  }, [active, running, period, values.length]);
  return values[i]!;
}

const fmt = (n: number) => n.toLocaleString("ru-RU").replace(/ /g, " ");

// ───────── 1. Главный баннер ─────────

export function HeroSlide() {
  const c = PROMO.hero;
  const revenue = useCountTo(184320);
  return (
    <div className={s.scene}>
      <Background />
      <Copy as="h1" eyebrow={c.eyebrow} title={<>Касса, склад и&nbsp;деньги. <em>Без&nbsp;лишнего шума.</em></>} text={c.text}>
        <div className={`${s.actions} ${s.reveal}`} style={v({ "--d": "270ms" })}>
          <CtaLink link={c.primary} primary onGlow />
          <CtaLink link={c.secondary} />
        </div>
        <div className={`${s.badges} ${s.reveal}`} style={v({ "--d": "360ms" })}>
          {c.badges.map((b) => (
            <span key={b}>{b}</span>
          ))}
        </div>
      </Copy>

      <div className={s.visual} aria-hidden>
        <div className={s.phoneIn}>
          <div className={s.hover}>
            <Phone>
              <PosScreen />
            </Phone>
          </div>
        </div>
        <div className={s.cards}>
          <Card icon={<TrendingUp size={16} />} pos={{ top: "8%", left: "2%" }} from={[90, 40]} delay={700} bob={0}>
            <small>Выручка сегодня</small>
            <strong>{fmt(revenue)} ₸</strong> <span className={s.up}>+12 %</span>
          </Card>
          <Card icon={<QrCode size={16} />} pos={{ top: "40%", right: "0%" }} from={[-90, 0]} delay={950} bob={1.2}>
            <small>Kaspi QR</small>
            <strong>оплачено 4 900 ₸</strong>
          </Card>
          <Card icon={<Gift size={16} />} pos={{ bottom: "8%", left: "6%" }} from={[80, -40]} delay={1200} bob={2.4} className={s.hideSm}>
            <small>Айгуль, бонусы</small>
            <strong>+245 на счёт</strong>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** Экран кассы: строки чека добавляются, кнопка «Оплатить» нажимается, появляется пробитый чек. Цикл 10 с. */
function PosScreen() {
  const lines: [string, string, string, string][] = [
    ["Молоко 3,2 % 1 л", "× 2", "1 120", "#e3ede8"],
    ["Хлеб пшеничный", "× 1", "180", "#f5ebd3"],
    ["Кофе молотый 250 г", "× 1", "2 450", "#e0eaf1"],
  ];
  return (
    <>
      <div className={s.posTop}>
        <span>
          Касса 1<small>смена № 12 · открыта</small>
        </span>
        <span className={s.posDot} />
      </div>
      <div className={s.posLines}>
        {lines.map(([name, q, sum, c], i) => (
          <div key={name} className={s.posLine} style={v({ "--d": `${i * 0.9}s` })}>
            <span className={s.posIcon} style={v({ "--c": c })} />
            <span className={s.posName}>
              <b>{name}</b>
              <small>{q}</small>
            </span>
            <b>{sum} ₸</b>
          </div>
        ))}
      </div>
      <div className={s.posTotal}>
        <div className={s.posSum}>
          <span>Итого</span>
          <strong>3 750 ₸</strong>
        </div>
        <div className={s.posPay}>Оплатить · F9</div>
      </div>
      <div className={s.posDone}>
        <span className={s.posCheck}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5 10 17 19 7" />
          </svg>
        </span>
        <strong>Чек № 000184 пробит</strong>
        <small>Сдача 1 250 ₸ · фискальный признак выдан</small>
        <span className={s.qr} />
      </div>
    </>
  );
}

// ───────── 2. Возможности: ноутбук с аналитикой ─────────

const TABS = ["Сегодня", "Неделя", "Месяц"] as const;
const KPI_SETS = [
  { rev: 184320, avg: 2310, rec: 79, margin: 246 },
  { rev: 1268400, avg: 2405, rec: 527, margin: 252 },
  { rev: 5391700, avg: 2378, rec: 2267, margin: 249 },
];
const BARS = [38, 52, 44, 70, 62, 88, 74, 96, 80, 66, 58, 72];

export function FeaturesSlide() {
  const c = PROMO.features;
  const tab = useCycle([0, 1, 2] as const, 3200);
  const k = KPI_SETS[tab]!;
  const rev = useCountTo(k.rev, 900);
  const rec = useCountTo(k.rec, 900);
  const tiltRef = useRef<HTMLDivElement>(null);

  // Лёгкий наклон ноутбука за курсором (только мышь; на телефонах и при сниженной анимации — без наклона).
  const onMove = (e: React.PointerEvent) => {
    const el = tiltRef.current;
    if (!el || e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ry", `${(-10 + x * 14).toFixed(2)}deg`);
    el.style.setProperty("--rx", `${(6 - y * 10).toFixed(2)}deg`);
  };
  const onLeave = () => {
    tiltRef.current?.style.removeProperty("--ry");
    tiltRef.current?.style.removeProperty("--rx");
  };

  return (
    <div className={s.scene}>
      <Background />
      <Copy eyebrow={c.eyebrow} title={<>Видно, сколько вы <em>зарабатываете</em></>} text={c.text}>
        <div className={`${s.badges} ${s.reveal}`} style={v({ "--d": "270ms" })}>
          {c.points.map((p) => (
            <span key={p}>{p}</span>
          ))}
        </div>
        <div className={`${s.actions} ${s.reveal}`} style={v({ "--d": "360ms" })}>
          <CtaLink link={c.primary} primary onGlow />
        </div>
      </Copy>

      <div className={s.visual} onPointerMove={onMove} onPointerLeave={onLeave} aria-hidden>
        <div className={s.laptopIn}>
          <div ref={tiltRef} className={s.tilt}>
            <div className={s.laptop}>
              <div className={s.lid}>
                <div className={s.dash}>
                  <div className={s.side}>
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </div>
                  <div className={s.main}>
                    <div className={s.tabs}>
                      {TABS.map((t, i) => (
                        <span key={t} data-on={i === tab}>
                          {t}
                        </span>
                      ))}
                    </div>
                    <div className={s.kpis}>
                      <div className={s.kpi}>
                        <small>Выручка</small>
                        <b>{fmt(rev)} ₸</b>
                        <em>▲ 12 %</em>
                      </div>
                      <div className={s.kpi}>
                        <small>Средний чек</small>
                        <b>{fmt(k.avg)} ₸</b>
                        <em>▲ 4 %</em>
                      </div>
                      <div className={s.kpi}>
                        <small>Маржа</small>
                        <b>{(k.margin / 10).toLocaleString("ru-RU")} %</b>
                        <em>▲ 0,8</em>
                      </div>
                      <div className={s.kpi}>
                        <small>Чеков</small>
                        <b>{fmt(rec)}</b>
                        <em>▲ 9 %</em>
                      </div>
                    </div>
                    <div className={s.charts}>
                      <div className={s.chart}>
                        <small style={{ color: "#8b887f" }}>Выручка по часам</small>
                        <div className={s.bars}>
                          {BARS.map((h, i) => (
                            <i key={i} style={v({ "--h": `${h}%`, "--d": `${300 + i * 60}ms`, "--k": (0.7 + ((i * 37) % 30) / 100).toFixed(2) })} />
                          ))}
                        </div>
                      </div>
                      <div className={s.chart}>
                        <small style={{ color: "#8b887f" }}>Оплаты</small>
                        <div className={s.donut}>
                          <svg viewBox="0 0 42 42">
                            <circle cx="21" cy="21" r="15.9" fill="none" stroke="#e4e1da" strokeWidth="6" />
                            <circle cx="21" cy="21" r="15.9" fill="none" stroke="#1f5e4b" strokeWidth="6" pathLength={100} />
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className={s.toast}>
                    <i />
                    Чек № 000185 · 2 840 ₸
                  </div>
                </div>
              </div>
              <div className={s.deck} />
            </div>
          </div>
        </div>
        <div className={s.cards}>
          <Card icon={<BarChart3 size={16} />} pos={{ top: "6%", right: "2%" }} from={[-80, 40]} delay={800} bob={0.6}>
            <small>Маржа за неделю</small>
            <strong>25,2 %</strong> <span className={s.up}>▲ 0,8</span>
          </Card>
          <Card icon={<Package size={16} />} pos={{ bottom: "10%", left: "0%" }} from={[80, -30]} delay={1050} bob={1.8}>
            <small>Ниже минимума</small>
            <strong>3 товара — заказать</strong>
          </Card>
          <Card icon={<Truck size={16} />} pos={{ bottom: "2%", right: "6%" }} from={[-60, -40]} delay={1300} bob={3} className={s.hideSm}>
            <small>Заказ № 00012</small>
            <strong>принят на склад</strong>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ───────── 3. Интеграции: центр и узлы ─────────

// Координаты в системе viewBox 600×400; узлы ставятся в те же точки в процентах.
const NODES = [
  { x: 92, y: 70, icon: <ScanLine size={15} />, label: "Сканер штрихкодов" },
  { x: 510, y: 62, icon: <Barcode size={15} />, label: "Нацкаталог товаров" },
  { x: 560, y: 210, icon: <QrCode size={15} />, label: "Kaspi QR и карта" },
  { x: 500, y: 345, icon: <Receipt size={15} />, label: "ОФД и Z-отчёт" },
  { x: 100, y: 340, icon: <Gift size={15} />, label: "Бонусы клиентов" },
  { x: 40, y: 205, icon: <Package size={15} />, label: "Склад и закупки" },
  { x: 300, y: 25, icon: <Bot size={15} />, label: "ИИ-помощник" },
];
const wire = (x: number, y: number) => {
  const cx = 300;
  const cy = 200;
  const mx = (x + cx) / 2;
  return `M${cx} ${cy} C ${mx} ${cy}, ${mx} ${y}, ${x} ${y}`;
};

export function IntegrationsSlide() {
  const c = PROMO.integrations;
  const svgRef = useRef<SVGSVGElement>(null);
  const { active, running } = useContext(SlideState);
  const [motion, setMotion] = useState(true);

  useEffect(() => setMotion(!matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  // SMIL-анимации точек ставим на паузу вместе со слайдом.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    if (active && running) svg.unpauseAnimations();
    else svg.pauseAnimations();
  }, [active, running]);

  const FEED: [string, string][] = [
    ["Чек № 000184", "списано со склада: 4 позиции"],
    ["Kaspi QR · 4 900 ₸", "деньги — на счёт Kaspi"],
    ["Нацкаталог", "по штрихкоду найден товар"],
    ["Айгуль", "+245 бонусов за покупку"],
  ];

  return (
    <div className={s.scene}>
      <Background grid />
      <Copy eyebrow={c.eyebrow} title={<>Один чек двигает <em>склад, деньги и&nbsp;бонусы</em></>} text={c.text}>
        <div className={`${s.actions} ${s.reveal}`} style={v({ "--d": "270ms" })}>
          <CtaLink link={c.primary} primary onGlow />
        </div>
      </Copy>

      <div className={s.visual} aria-hidden>
        <div className={s.net}>
          <svg ref={svgRef} className={s.wires} viewBox="0 0 600 400" preserveAspectRatio="none">
            {NODES.map((n, i) => (
              <path key={i} id={`kp-wire-${i}`} d={wire(n.x, n.y)} style={v({ "--d": `${200 + i * 120}ms` })} />
            ))}
            {motion &&
              NODES.map((n, i) => (
                <circle key={i} r="3">
                  <animateMotion dur={`${3 + (i % 3)}s`} begin={`${1 + i * 0.4}s`} repeatCount="indefinite" keyPoints={i % 2 ? "0;1" : "1;0"} keyTimes="0;1" calcMode="linear">
                    <mpath href={`#kp-wire-${i}`} />
                  </animateMotion>
                </circle>
              ))}
          </svg>
          {NODES.map((n, i) => (
            <div key={n.label} className={s.node} title={n.label} style={v({ left: `${(n.x / 600) * 100}%`, top: `${(n.y / 400) * 100}%`, "--d": `${400 + i * 130}ms` })}>
              <span className={s.cardIcon}>{n.icon}</span>
              <span className={s.nodeLabel}>{n.label}</span>
            </div>
          ))}
          <div className={s.hub}>
            <div className={s.hubHead}>
              <span className={s.hubLogo}>
                <Wallet size={14} />
              </span>
              Kassa · в работе
            </div>
            <ul className={s.feed}>
              {FEED.map(([t, d], i) => (
                <li key={t} style={v({ "--d": `${i * 3}s` })}>
                  <Check size={14} color="#2e6b50" />
                  <span>
                    <b>{t}</b>
                    <i>{d}</i>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────── 4. Призыв к действию ─────────

export function CtaSlide() {
  const c = PROMO.cta;
  return (
    <div className={s.scene}>
      <Background warm />
      <Copy eyebrow={c.eyebrow} title={<>Первый чек — <em>через пять минут</em></>} text={c.text}>
        <div className={`${s.chips} ${s.reveal}`} style={v({ "--d": "270ms" })}>
          {c.chips.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
        <div className={`${s.actions} ${s.reveal}`} style={v({ "--d": "360ms" })}>
          <CtaLink link={c.primary} primary onGlow />
          <CtaLink link={c.secondary} />
        </div>
      </Copy>

      <div className={s.visual} aria-hidden>
        <span className={s.ring} />
        <span className={`${s.ring} ${s.ring2}`} />
        <div className={s.ctaPhone}>
          <div className={s.hover}>
            <Phone>
              <div className={s.plan}>
                <h4>Тариф «Бесплатный»</h4>
                <p>0 ₸</p>
                <ul>
                  {["Онлайн-касса и смены", "Склад и остатки", "Клиенты и бонусы"].map((x, i) => (
                    <li key={x} style={v({ "--d": `${i * 0.5}s` })}>
                      {x}
                    </li>
                  ))}
                </ul>
                <div className={s.posPay}>Начать бесплатно</div>
              </div>
            </Phone>
          </div>
        </div>
        <div className={s.cards}>
          <Card icon={<Check size={16} />} pos={{ top: "14%", left: "4%" }} from={[80, 30]} delay={800} bob={0.4}>
            <small>Регистрация</small>
            <strong>по почте, без карты</strong>
          </Card>
          <Card icon={<Receipt size={16} />} pos={{ bottom: "12%", right: "4%" }} from={[-80, -30]} delay={1050} bob={1.6}>
            <small>Первый чек</small>
            <strong>через 5 минут</strong>
          </Card>
        </div>
      </div>
    </div>
  );
}
