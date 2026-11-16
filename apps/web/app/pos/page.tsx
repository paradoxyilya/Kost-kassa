"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Banknote, Check, Clock, CreditCard, Mail, Maximize, MessageCircle, Minus, PauseCircle, Percent, Plus, Printer, QrCode, ScanBarcode, ShoppingBag, Split, Trash2, UserPlus } from "lucide-react";
import { Badge, Button, cn, EmptyState, Field, formatMoney, formatNumber, IconButton, Input, Kbd, Modal, SearchInput, Segmented, useToast } from "@kassa/ui";
import { PseudoQr } from "@/components/pseudo-qr";
import { ThemeToggle } from "@/components/theme-toggle";
import { CATEGORIES, PRODUCTS, STORE, type Product } from "@/lib/mock";

type Line = { id: string; qty: number };
type Method = "cash" | "card" | "kaspi" | "mixed";
type Parked = { id: number; lines: Line[]; discountPct: number; at: string };
type Done = { number: string; total: number; change: number; method: Method; fiscalSign: string };

const byId = new Map(PRODUCTS.map((p) => [p.id, p]));

/** Расчёт чека в целых тиынах. На этапе 4 переедет в packages/domain. */
function calc(lines: Line[], discountPct: number) {
  const subtotal = lines.reduce((s, l) => s + byId.get(l.id)!.price * l.qty, 0);
  const discount = Math.round((subtotal * discountPct) / 100);
  const total = subtotal - discount;
  const vat = Math.round((total * STORE.vatRateBp) / (10_000 + STORE.vatRateBp));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  return { subtotal, discount, total, vat, count };
}

const METHOD_LABEL: Record<Method, string> = { cash: "Наличные", card: "Карта", kaspi: "Kaspi QR", mixed: "Смешанная" };

export default function PosPage() {
  const toast = useToast();
  const searchRef = useRef<HTMLInputElement>(null);

  const [stock, setStock] = useState(() => new Map(PRODUCTS.map((p) => [p.id, p.stock])));
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [discountPct, setDiscountPct] = useState(0);
  const [parked, setParked] = useState<Parked[]>([]);
  const [receiptNo, setReceiptNo] = useState(184);

  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [parkedOpen, setParkedOpen] = useState(false);

  const [method, setMethod] = useState<Method>("cash");
  const [received, setReceived] = useState("");
  const [done, setDone] = useState<Done | null>(null);

  const totals = useMemo(() => calc(lines, discountPct), [lines, discountPct]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) => (category === "all" || p.category === category) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)),
    );
  }, [query, category]);

  const add = useCallback(
    (p: Product) => {
      setLines((ls) => {
        const cur = ls.find((l) => l.id === p.id);
        const nextQty = (cur?.qty ?? 0) + 1;
        if (nextQty > (stock.get(p.id) ?? 0)) {
          toast({ tone: "warn", title: "Остаток уйдёт в минус", description: `${p.name}: на складе ${stock.get(p.id) ?? 0} ${p.unit}. Продажу можно продолжить.` });
        }
        return cur ? ls.map((l) => (l.id === p.id ? { ...l, qty: nextQty } : l)) : [...ls, { id: p.id, qty: 1 }];
      });
    },
    [stock, toast],
  );

  const setQty = (id: string, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.id !== id) : ls.map((l) => (l.id === id ? { ...l, qty } : l))));

  const clear = () => {
    setLines([]);
    setDiscountPct(0);
  };

  const park = useCallback(() => {
    if (!lines.length) return;
    const at = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    setParked((ps) => [...ps, { id: Date.now(), lines, discountPct, at }]);
    clear();
    setCartOpen(false);
    toast({ title: "Чек отложен", description: "Вернуться к нему можно из списка отложенных." });
  }, [lines, discountPct, toast]);

  const restore = (pk: Parked) => {
    if (lines.length) {
      toast({ tone: "warn", title: "Сначала завершите текущий чек", description: "Оплатите его или отложите." });
      return;
    }
    setLines(pk.lines);
    setDiscountPct(pk.discountPct);
    setParked((ps) => ps.filter((x) => x.id !== pk.id));
    setParkedOpen(false);
  };

  const openPay = useCallback(() => {
    if (!lines.length) return;
    setMethod("cash");
    setReceived("");
    setDone(null);
    setCartOpen(false);
    setPayOpen(true);
  }, [lines.length]);

  const receivedTiyn = Math.round((Number(received.replace(",", ".")) || 0) * 100);
  const cashPart = method === "cash" ? (received ? receivedTiyn : totals.total) : method === "mixed" ? Math.min(receivedTiyn, totals.total) : 0;
  const change = method === "cash" && received ? receivedTiyn - totals.total : 0;
  const payInvalid = method === "cash" && received !== "" && receivedTiyn < totals.total;
  const mixedInvalid = method === "mixed" && (receivedTiyn <= 0 || receivedTiyn >= totals.total);

  const confirm = () => {
    if (payInvalid || mixedInvalid) return;
    setStock((s) => {
      const next = new Map(s);
      for (const l of lines) next.set(l.id, (next.get(l.id) ?? 0) - l.qty);
      return next;
    });
    setDone({
      number: String(receiptNo).padStart(6, "0"),
      total: totals.total,
      change: Math.max(change, 0),
      method,
      fiscalSign: String(2_860_000_000 + receiptNo * 7919),
    });
    setReceiptNo((n) => n + 1);
  };

  const finish = () => {
    setPayOpen(false);
    setDone(null);
    clear();
    searchRef.current?.focus();
  };

  // Горячие клавиши
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F4") {
        e.preventDefault();
        if (lines.length) setDiscountOpen(true);
      } else if (e.key === "F8") {
        e.preventDefault();
        park();
      } else if (e.key === "F9") {
        e.preventDefault();
        openPay();
      } else if (e.key === "Enter" && done) {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length, park, openPay, done]);

  // Сканер штрихкодов вводит код и жмёт Enter
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const q = query.trim();
    const exact = PRODUCTS.find((p) => p.barcode === q || p.sku.toLowerCase() === q.toLowerCase());
    const target = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (target) {
      add(target);
      setQuery("");
    } else if (q) {
      toast({ tone: "bad", title: "Товар не найден", description: `Штрихкод или артикул «${q}» не заведён в номенклатуре.` });
    }
  };

  const quickCash = useMemo(() => {
    const t = totals.total / 100;
    const set = new Set<number>();
    for (const step of [500, 1000, 2000, 5000, 10000, 20000]) {
      const v = Math.ceil(t / step) * step;
      if (v > t) set.add(v);
    }
    return [...set].slice(0, 4);
  }, [totals.total]);

  const cart = (
    <CartPanel
      lines={lines}
      totals={totals}
      discountPct={discountPct}
      onQty={setQty}
      onClear={clear}
      onPark={park}
      onDiscount={() => setDiscountOpen(true)}
      onPay={openPay}
    />
  );

  return (
    <div className="flex h-dvh flex-col bg-bg">
      {/* Верхняя панель */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/dashboard" aria-label="В кабинет" title="В кабинет" className="flex size-10 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
            <ArrowLeft size={20} />
          </Link>
          <div className="min-w-0">
            <p className="truncate text-base font-medium text-ink">
              {STORE.register} <span className="font-normal text-ink-3">· смена № {STORE.shift}</span>
            </p>
            <p className="truncate text-xs text-ink-3">
              {STORE.cashier} · открыта в {STORE.shiftOpenedAt}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <span className="mr-2 hidden items-center gap-2 text-sm text-ink-2 md:flex">
            <span className="size-2 rounded-full bg-ok" />
            На связи с ОФД
          </span>
          <Button variant="ghost" size="md" icon={<Clock size={18} />} onClick={() => setParkedOpen(true)}>
            <span className="hidden sm:inline">Отложенные</span>
            {parked.length > 0 && <Badge tone="accent">{parked.length}</Badge>}
          </Button>
          <span className="hidden md:block">
            <IconButton label="Во весь экран" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
              <Maximize size={18} />
            </IconButton>
          </span>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Каталог */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-col gap-3 px-3 pt-3 sm:px-4 sm:pt-4">
            <SearchInput
              big
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder="Название, артикул или штрихкод"
              autoFocus
              trailing={
                <span className="flex items-center gap-2 text-ink-3">
                  <ScanBarcode size={18} className="lg:hidden" />
                  <Kbd desktopOnly>F2</Kbd>
                </span>
              }
            />
            <div className="no-scrollbar -mx-3 flex gap-2 overflow-x-auto px-3 sm:-mx-4 sm:px-4">
              {["all", ...CATEGORIES].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={cn(
                    "h-10 shrink-0 rounded-md border px-4 text-base font-medium whitespace-nowrap transition-colors duration-150",
                    category === c ? "border-ink bg-ink text-bg" : "border-line-strong bg-surface text-ink-2 hover:bg-sunken hover:text-ink",
                  )}
                >
                  {c === "all" ? "Все" : c}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-28 sm:px-4 lg:pb-4">
            {visible.length === 0 ? (
              <EmptyState icon={<ScanBarcode size={24} />} title="Товар не найден" action={<Button onClick={() => setQuery("")}>Очистить поиск</Button>}>
                По запросу «{query}» ничего нет. Проверьте штрихкод или добавьте товар в номенклатуру.
              </EmptyState>
            ) : (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                {visible.map((p) => {
                  const inCart = lines.find((l) => l.id === p.id)?.qty ?? 0;
                  const left = (stock.get(p.id) ?? 0) - inCart;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => add(p)}
                      className={cn(
                        "relative flex min-h-24 flex-col justify-between gap-3 rounded-md border bg-surface p-3 text-left transition-colors duration-150 active:bg-sunken",
                        inCart ? "border-accent-ink" : "border-line hover:border-line-strong",
                      )}
                    >
                      <span className="line-clamp-2 pr-6 text-base leading-5 text-ink">{p.name}</span>
                      <span className="flex items-end justify-between gap-2">
                        <span className="num text-md font-medium text-ink">{formatMoney(p.price)}</span>
                        <span className={cn("text-xs", left <= 0 ? "text-bad" : left < p.min ? "text-warn" : "text-ink-3")}>{left <= 0 ? "нет" : `${formatNumber(left)} ${p.unit}`}</span>
                      </span>
                      {inCart > 0 && <span className="tnum absolute top-2 right-2 flex h-6 min-w-6 items-center justify-center rounded-sm bg-accent px-1.5 text-xs font-semibold text-on-accent">{inCart}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Чек — десктоп и планшет */}
        <aside className="hidden w-[400px] shrink-0 flex-col border-l border-line bg-surface lg:flex xl:w-[440px]">{cart}</aside>
      </div>

      {/* Телефон: итог и переход к чеку под большим пальцем */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <Button variant="primary" size="xl" block disabled={!lines.length} onClick={() => setCartOpen(true)} className="justify-between">
          <span className="flex items-center gap-2">
            <ShoppingBag size={20} />
            {lines.length ? `Чек · ${formatNumber(totals.count)} шт` : "Чек пуст"}
          </span>
          <span className="num">{formatMoney(totals.total)}</span>
        </Button>
      </div>

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={`Чек № ${String(receiptNo).padStart(6, "0")}`} size="md">
        <div className="-mx-5 -my-5 flex min-h-[50dvh] flex-col sm:-mx-6">{cart}</div>
      </Modal>

      {/* Скидка */}
      <Modal open={discountOpen} onClose={() => setDiscountOpen(false)} title="Скидка на чек" size="sm">
        <div className="grid grid-cols-4 gap-2">
          {[0, 3, 5, 10, 15, 20, 30, 50].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => {
                setDiscountPct(v);
                setDiscountOpen(false);
              }}
              className={cn(
                "tnum h-14 rounded-md border text-md font-medium transition-colors duration-150",
                discountPct === v ? "border-accent-ink bg-accent-soft text-accent-ink" : "border-line-strong bg-surface text-ink hover:bg-sunken",
              )}
            >
              {v === 0 ? "Нет" : v + " %"}
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-ink-3">Скидка больше 20 % требует права «Ручная скидка» — без него касса попросит PIN администратора.</p>
      </Modal>

      {/* Отложенные чеки */}
      <Modal open={parkedOpen} onClose={() => setParkedOpen(false)} title="Отложенные чеки" size="sm">
        {parked.length === 0 ? (
          <EmptyState className="py-4" icon={<PauseCircle size={24} />} title="Отложенных чеков нет">
            Если покупатель отошёл, отложите чек и обслужите следующего. Клавиша F8.
          </EmptyState>
        ) : (
          <ul className="-my-2 flex flex-col">
            {parked.map((pk) => {
              const t = calc(pk.lines, pk.discountPct);
              return (
                <li key={pk.id} className="border-b border-line last:border-0">
                  <button type="button" onClick={() => restore(pk)} className="flex h-16 w-full items-center justify-between gap-3 text-left">
                    <span>
                      <span className="block text-base text-ink">
                        {formatNumber(t.count)} шт · {byId.get(pk.lines[0]!.id)!.name.split(" ").slice(0, 2).join(" ")}…
                      </span>
                      <span className="block text-xs text-ink-3">отложен в {pk.at}</span>
                    </span>
                    <span className="num text-md font-medium">{formatMoney(t.total)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      {/* Оплата */}
      <Modal
        open={payOpen}
        onClose={done ? finish : () => setPayOpen(false)}
        title={done ? `Чек № ${done.number} пробит` : "Оплата"}
        description={done ? `${METHOD_LABEL[done.method]} · ${formatMoney(done.total)}` : undefined}
        size="md"
        footer={
          done ? (
            <Button variant="primary" size="lg" block onClick={finish}>
              Новый чек
              <Kbd onAccent desktopOnly className="ml-1">Enter</Kbd>
            </Button>
          ) : (
            <Button variant="primary" size="xl" block disabled={payInvalid || mixedInvalid} onClick={confirm} icon={<Check size={20} />}>
              Пробить чек
            </Button>
          )
        }
      >
        {done ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-start gap-5">
              <div className="rounded-md border border-line bg-surface p-2 text-ink">
                <PseudoQr seed={done.fiscalSign} size={104} />
              </div>
              <dl className="flex min-w-0 flex-1 flex-col text-base">
                {done.change > 0 && (
                  <div className="mb-2 border-b border-line pb-3">
                    <dt className="text-sm text-ink-2">Сдача</dt>
                    <dd className="num text-xl font-semibold text-ink">{formatMoney(done.change)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-2">Фискальный признак</dt>
                  <dd className="code text-ink">{done.fiscalSign}</dd>
                </div>
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-2">ОФД</dt>
                  <dd className="text-ink">Тестовый, принят</dd>
                </div>
              </dl>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Button size="lg" icon={<Printer size={18} />} onClick={() => toast({ title: "Отправлено на печать" })}>
                Печать
              </Button>
              <Button size="lg" icon={<MessageCircle size={18} />} onClick={() => toast({ title: "Чек отправлен в WhatsApp" })}>
                WhatsApp
              </Button>
              <Button size="lg" icon={<Mail size={18} />} onClick={() => toast({ title: "Чек отправлен на почту" })}>
                Почта
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex items-baseline justify-between border-b border-line pb-4">
              <span className="text-base text-ink-2">К оплате</span>
              <span className="num text-2xl font-semibold tracking-tight text-ink">{formatMoney(totals.total)}</span>
            </div>
            <Segmented
              block
              size="lg"
              value={method}
              onChange={(m) => {
                setMethod(m);
                setReceived("");
              }}
              options={[
                { value: "cash", label: (<><Banknote size={18} className="hidden sm:block" />Наличные</>) },
                { value: "card", label: (<><CreditCard size={18} className="hidden sm:block" />Карта</>) },
                { value: "kaspi", label: (<><QrCode size={18} className="hidden sm:block" />Kaspi</>) },
                { value: "mixed", label: (<><Split size={18} className="hidden sm:block" />Смешан.</>) },
              ]}
            />

            {method === "cash" && (
              <>
                <Field label="Получено от покупателя" error={payInvalid ? `Не хватает ${formatMoney(totals.total - receivedTiyn)}` : undefined} hint="Оставьте пустым, если без сдачи">
                  <Input numeric inputMode="decimal" className="h-14 text-lg" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^\d.,]/g, ""))} placeholder={formatMoney(totals.total, { currency: false })} invalid={payInvalid} />
                </Field>
                <div className="grid grid-cols-4 gap-2">
                  {quickCash.map((v) => (
                    <button key={v} type="button" onClick={() => setReceived(String(v))} className="num h-12 rounded-md border border-line-strong bg-surface text-base text-ink transition-colors duration-150 hover:bg-sunken">
                      {formatNumber(v)}
                    </button>
                  ))}
                </div>
                <div className="flex items-baseline justify-between border-t border-line pt-4">
                  <span className="text-base text-ink-2">Сдача</span>
                  <span className="num text-xl font-semibold text-ink">{formatMoney(Math.max(change, 0))}</span>
                </div>
              </>
            )}

            {method === "card" && (
              <p className="border-l-2 border-line-strong py-1 pl-4 text-base text-ink-2">
                Введите сумму <span className="num text-ink">{formatMoney(totals.total)}</span> на терминале и дождитесь одобрения. После этого пробейте чек.
              </p>
            )}

            {method === "kaspi" && (
              <div className="flex items-center gap-5">
                <div className="rounded-md border border-line bg-surface p-2 text-ink">
                  <PseudoQr seed={"kaspi" + totals.total} size={120} />
                </div>
                <p className="text-base text-ink-2">
                  Покупатель сканирует код в приложении Kaspi.kz и подтверждает оплату <span className="num text-ink">{formatMoney(totals.total)}</span>. Когда деньги придут, пробейте чек.
                </p>
              </div>
            )}

            {method === "mixed" && (
              <>
                <Field label="Наличными" error={mixedInvalid && received ? "Сумма должна быть больше нуля и меньше итога" : undefined}>
                  <Input numeric inputMode="decimal" className="h-14 text-lg" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0" />
                </Field>
                <div className="flex items-baseline justify-between border-t border-line pt-4">
                  <span className="text-base text-ink-2">Остаток картой</span>
                  <span className="num text-xl font-semibold text-ink">{formatMoney(totals.total - cashPart)}</span>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function CartPanel({
  lines,
  totals,
  discountPct,
  onQty,
  onClear,
  onPark,
  onDiscount,
  onPay,
}: {
  lines: Line[];
  totals: ReturnType<typeof calc>;
  discountPct: number;
  onQty: (id: string, qty: number) => void;
  onClear: () => void;
  onPark: () => void;
  onDiscount: () => void;
  onPay: () => void;
}) {
  const empty = lines.length === 0;
  return (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        <button type="button" className="flex h-10 items-center gap-2 rounded-md px-2 text-base text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
          <UserPlus size={18} />
          Покупатель
        </button>
        <Button variant="ghost" size="sm" disabled={empty} onClick={onClear} icon={<Trash2 size={16} />}>
          Очистить
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {empty ? (
          <EmptyState icon={<ScanBarcode size={24} />} title="Чек пуст">
            Отсканируйте штрихкод или выберите товар в каталоге.
          </EmptyState>
        ) : (
          <ul>
            {lines.map((l) => {
              const p = byId.get(l.id)!;
              return (
                <li key={l.id} className="flex items-center gap-3 border-b border-line py-3">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-base leading-5 text-ink">{p.name}</p>
                    <p className="num text-xs text-ink-3">
                      {formatMoney(p.price, { currency: false })} × {l.qty}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center rounded-md border border-line-strong">
                    <button type="button" aria-label="Меньше" onClick={() => onQty(l.id, l.qty - 1)} className="flex size-10 items-center justify-center text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
                      {l.qty === 1 ? <Trash2 size={16} /> : <Minus size={16} />}
                    </button>
                    <span className="num w-8 text-center text-base">{l.qty}</span>
                    <button type="button" aria-label="Больше" onClick={() => onQty(l.id, l.qty + 1)} className="flex size-10 items-center justify-center text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
                      <Plus size={16} />
                    </button>
                  </div>
                  <span className="num w-16 shrink-0 text-right text-base text-ink">{formatMoney(p.price * l.qty, { currency: false })}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="shrink-0 border-t border-line-strong px-4 pt-3 pb-4">
        <dl className="flex flex-col gap-1 text-base">
          <div className="flex justify-between">
            <dt className="text-ink-2">Подытог</dt>
            <dd className="num text-ink-2">{formatMoney(totals.subtotal)}</dd>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-2">Скидка {discountPct} %</dt>
              <dd className="num text-bad">−{formatMoney(totals.discount)}</dd>
            </div>
          )}
          <div className="mt-2 flex items-baseline justify-between">
            <dt className="text-md font-semibold text-ink">Итого</dt>
            <dd className="num text-2xl font-semibold tracking-tight text-ink">{formatMoney(totals.total)}</dd>
          </div>
          <div className="flex justify-between text-xs text-ink-3">
            <dt>в том числе НДС {STORE.vatRateBp / 100} %</dt>
            <dd className="num">{formatMoney(totals.vat)}</dd>
          </div>
        </dl>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button size="lg" disabled={empty} onClick={onPark} icon={<PauseCircle size={18} />}>
            Отложить
            <Kbd desktopOnly className="ml-1">F8</Kbd>
          </Button>
          <Button size="lg" disabled={empty} onClick={onDiscount} icon={<Percent size={18} />}>
            Скидка
            <Kbd desktopOnly className="ml-1">F4</Kbd>
          </Button>
        </div>
        <Button variant="primary" size="xl" block disabled={empty} onClick={onPay} className="mt-2">
          Оплатить
          <Kbd onAccent desktopOnly className="ml-1">F9</Kbd>
        </Button>
      </div>
    </>
  );
}
