"use client";

import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { PROMO } from "./content";
import { CtaSlide, FeaturesSlide, HeroSlide, IntegrationsSlide, SlideState } from "./slides";
import s from "./promo.module.css";

const SLIDES: { id: string; label: string; Component: ComponentType }[] = [
  { id: "hero", label: "Касса, склад и деньги", Component: HeroSlide },
  { id: "features", label: "Обзор в реальном времени", Component: FeaturesSlide },
  { id: "integrations", label: "Всё связано", Component: IntegrationsSlide },
  { id: "cta", label: "Начать бесплатно", Component: CtaSlide },
];

/**
 * Слайдер рекламных баннеров.
 * Автопереключение каждые PROMO.interval мс; пауза при наведении, фокусе внутри, вне экрана и на скрытой вкладке;
 * стрелки, точки, свайп, клавиши ←/→, кнопка остановки. При prefers-reduced-motion автопрокрутка выключена.
 * Анимации внутри запускаются заново только у слайда, который стал активным; остальные стоят на паузе.
 */
export function PromoSlider() {
  const n = SLIDES.length;
  const [index, setIndex] = useState(0);
  // Номер «показа» каждого слайда: меняется при активации, чтобы заново проиграть вход, но не трогать уходящий слайд.
  const [shows, setShows] = useState<number[]>(() => SLIDES.map(() => 0));
  const [autoplay, setAutoplay] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);

  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Слайдер вне экрана — анимации и таймер стоят.
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const sync = () => setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  const go = useCallback(
    (to: number) => {
      const next = (to + n) % n;
      if (next === index) return;
      setIndex(next);
      setShows((sh) => sh.map((v, i) => (i === next ? v + 1 : v)));
    },
    [n, index],
  );

  const running = onScreen && pageVisible;
  const playing = autoplay && !reduced && running && !hovered && !focused;

  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => go(index + 1), PROMO.interval);
    return () => clearTimeout(t);
  }, [playing, index, go]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") (e.preventDefault(), go(index + 1));
    else if (e.key === "ArrowLeft") (e.preventDefault(), go(index - 1));
  };

  // Свайп: горизонтальное движение больше 50 px и больше вертикального.
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.2) go(index + (dx < 0 ? 1 : -1));
  };

  return (
    <section
      ref={rootRef}
      className={s.root}
      data-run={running}
      aria-roledescription="карусель"
      aria-label="Kassa — возможности"
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      // Пауза при работе с клавиатуры (видимый фокус); клик мышью или тап по точке автопрокрутку не останавливает.
      onFocus={(e) => e.target.matches(":focus-visible") && setFocused(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setFocused(false)}
    >
      <div className={s.track} aria-live={playing ? "off" : "polite"}>
        {SLIDES.map(({ id, label, Component }, i) => {
          const active = i === index;
          return (
            <div key={id} className={s.slide} data-active={active} role="group" aria-roledescription="слайд" aria-label={`${i + 1} из ${n}: ${label}`} aria-hidden={!active} inert={!active}>
              <SlideState.Provider value={{ active, running }}>
                <Component key={shows[i]} />
              </SlideState.Provider>
            </div>
          );
        })}
      </div>

      <div className={s.controls}>
        <div className={s.dots} role="tablist" aria-label="Слайды">
          {SLIDES.map(({ id, label }, i) => (
            <button key={id} type="button" role="tab" className={s.dot} aria-label={label} aria-selected={i === index} aria-current={i === index} data-paused={!playing} onClick={() => go(i)}>
              {i === index && autoplay && !reduced && <span key={`${index}-${shows[i]}`} className={s.progress} style={{ ["--t" as string]: `${PROMO.interval}ms` }} />}
            </button>
          ))}
        </div>
        <div className={s.navBtns}>
          {!reduced && (
            <button type="button" className={s.navBtn} onClick={() => setAutoplay((a) => !a)} aria-label={autoplay ? "Остановить автопрокрутку" : "Включить автопрокрутку"} aria-pressed={!autoplay}>
              {autoplay ? <Pause size={16} /> : <Play size={16} />}
            </button>
          )}
          <button type="button" className={s.navBtn} onClick={() => go(index - 1)} aria-label="Предыдущий слайд">
            <ChevronLeft size={18} />
          </button>
          <button type="button" className={s.navBtn} onClick={() => go(index + 1)} aria-label="Следующий слайд">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
    </section>
  );
}
