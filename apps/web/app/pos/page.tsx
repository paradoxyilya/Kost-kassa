"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Banknote, Check, Clock, CreditCard, Lock, Maximize, Minus, PauseCircle, Percent, Plus, QrCode, ScanBarcode, ShoppingBag, Split, Trash2, Undo2, UserPlus, Wallet, X } from "lucide-react";
import { Badge, Button, cn, EmptyState, Field, formatMoney, formatNumber, IconButton, Input, Kbd, Modal, SearchInput, Segmented, useConfirm, useToast } from "@kassa/ui";
import { PseudoQr } from "@/components/pseudo-qr";
import { ThemeToggle } from "@/components/theme-toggle";
import { useQuery } from "@tanstack/react-query";
import { maxBonusSpend, phoneSchema } from "@kassa/shared";
import { api, ApiError } from "@/lib/api";
import { useStoreData, type StoreInfo } from "@/lib/catalog";
import type { Product } from "@/lib/mock";
import { cashOperation, closeShift, createSale, openShift, parseTenge, useAfterPosChange, useRegisters, type PosRegister, type PosShift } from "@/lib/pos";
import { ReceiptActions } from "@/components/receipt-actions";
import type { ReceiptData } from "@kassa/shared";
import { useSession } from "@/lib/session";
import { LanguageSwitcher, useI18n, type I18nKey } from "@/lib/i18n";

type Line = { id: string; qty: number };
type Method = "cash" | "card" | "kaspi" | "mixed";
type PosCustomer = { id: string; fullName: string; phone: string | null; bonusBalance: number; discountBp: number };
type Parked = { id: number; lines: Line[]; discountPct: number; at: string; customer?: PosCustomer | null };
type Done = { id?: string; receipt?: ReceiptData; number: string; total: number; change: number; method: Method; fiscalSign: string | null; offline?: boolean; bonusSpent?: number; bonusEarned?: number; customer?: { name: string; balance: number } };

// у каждой категории свой цвет метки, считаем от названия чтобы не хранить
function catColor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 55% 52%)`;
}

// пик сканера: короткий высокий — нашли, низкий — такого кода нет
let audio: AudioContext | null = null;
function beep(ok: boolean) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = ok ? 1800 : 320;
    g.gain.setValueAtTime(0.08, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + (ok ? 0.08 : 0.2));
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + (ok ? 0.08 : 0.2));
  } catch {
    // нет звука — и ладно
  }
}

// время "14:05" в формате языка
function useTime() {
  const { dateLocale } = useI18n();
  return (iso: string) => new Date(iso).toLocaleTimeString(dateLocale, { hour: "2-digit", minute: "2-digit" });
}

// текст ошибки: от сервера как есть, остальное общей фразой
function useErrText() {
  const { t } = useI18n();
  return (e: unknown) => (e instanceof ApiError ? e.message : t("common.error"));
}

// есть ли у сотрудника право, владельцу можно всё
function usePermission() {
  const { me } = useSession();
  return (code: string) => !!me?.membership && (me.membership.isOwner || me.membership.permissions.includes(code));
}

// считаем чек в целых тиынах
function calc(lines: Line[], discountPct: number, byId: Map<string, Product>, vatRateBp: number) {
  const subtotal = lines.reduce((s, l) => s + byId.get(l.id)!.price * l.qty, 0);
  const discount = Math.round((subtotal * discountPct) / 100);
  const total = subtotal - discount;
  const vat = Math.round((total * vatRateBp) / (10_000 + vatRateBp));
  const count = lines.reduce((s, l) => s + l.qty, 0);
  return { subtotal, discount, total, vat, count };
}

const METHOD_KEY: Record<Method, I18nKey> = { cash: "pos.cash", card: "pos.card", kaspi: "pos.kaspi", mixed: "pos.mixed" };

export default function PosPage() {
  const data = useStoreData();
  const { t } = useI18n();
  const errText = useErrText();
  const confirm = useConfirm();
  const [selectedRegister, setSelectedRegister] = useState("");
  const registers = useRegisters(!data.demo);
  if (data.isLoading || (!data.demo && registers.isLoading)) {
    return <div className="flex h-dvh items-center justify-center text-base text-ink-3" aria-busy="true">{t("pos.loading")}</div>;
  }
  if (!data.demo && data.products.length === 0) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center px-4">
        <EmptyState
          icon={<ShoppingBag size={24} />}
          title={t("pos.noProducts")}
          action={
            <Link href="/stock" className="inline-flex h-10 items-center rounded-md bg-accent px-4 text-base font-medium text-on-accent">
              {t("pos.addProducts")}
            </Link>
          }
        >
          {t("pos.noProductsText")}
        </EmptyState>
      </div>
    );
  }
  const register = registers.data?.find(r => r.id === selectedRegister) ?? registers.data?.[0];
  if (!data.demo && !register) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center px-4">
        <EmptyState
          icon={<Lock size={24} />}
          title={t("pos.noRegister")}
          action={
            <Link href="/dashboard" className="inline-flex h-10 items-center rounded-md border border-line-strong px-4 text-base font-medium text-ink">
              {t("pos.toCabinet")}
            </Link>
          }
        >
          {registers.error ? errText(registers.error) : t("pos.noRegisterText")}
        </EmptyState>
      </div>
    );
  }
  return <>
    {!data.demo && (registers.data?.length ?? 0) > 1 && <div className="border-b border-line bg-surface px-4 py-2"><label className="flex items-center gap-2 text-sm text-ink-2">{t("pos.register")}: <select className="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-ink" value={register?.id} onChange={e => { const next = e.target.value; void confirm({ title: t("pos.switchRegister") }).then(ok => { if (ok) setSelectedRegister(next); }); }}>{registers.data?.map(r => <option key={r.id} value={r.id}>{r.branch.name} / {r.name}</option>)}</select></label></div>}
    <PosScreen key={data.demo ? "demo" : register?.id} products={data.products} store={data.store} demo={data.demo} register={data.demo ? undefined : register} />
  </>;
}

function PosScreen({ products: PRODUCTS, store: STORE, demo, register }: { products: Product[]; store: StoreInfo; demo: boolean; register?: PosRegister }) {
  const toast = useToast();
  const { t, dateLocale } = useI18n();
  const time = useTime();
  const errText = useErrText();
  const can = usePermission();
  const afterChange = useAfterPosChange();
  const shift = register?.shift ?? null;
  // смена закрыта - сразу предлагаем открыть
  const [shiftOpen, setShiftOpen] = useState(() => !demo && !!register && !register.shift);
  const [busy, setBusy] = useState(false);
  // id чека делаем при открытии оплаты, чтобы повтор после обрыва связи не задвоил продажу
  const saleIdRef = useRef<string>("");
  const searchRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map(PRODUCTS.map((p) => [p.id, p])), [PRODUCTS]);
  const CATEGORIES = useMemo(() => [...new Set(PRODUCTS.map((p) => p.category))], [PRODUCTS]);

  const [stock, setStock] = useState(() => new Map(PRODUCTS.map((p) => [p.id, p.stock])));
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [discountPct, setDiscountPct] = useState(0);
  const [parked, setParked] = useState<Parked[]>([]);
  const [receiptNo, setReceiptNo] = useState(demo ? 184 : 1);

  const [cartOpen, setCartOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [parkedOpen, setParkedOpen] = useState(false);

  const [method, setMethod] = useState<Method>("cash");
  const [received, setReceived] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [customer, setCustomer] = useState<PosCustomer | null>(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [bonusUse, setBonusUse] = useState(0);
  const bonusProgram = useQuery({ queryKey: ["customers", "bonus-settings"], queryFn: () => api<{ bonusEarnBp: number; bonusMaxSpendBp: number }>("/customers/bonus-settings"), enabled: !demo && can("crm.customer.view"), staleTime: 60_000 });

  const totals = useMemo(() => calc(lines, discountPct, byId, STORE.vatRateBp), [lines, discountPct, byId, STORE.vatRateBp]);
  // сколько бонусов можно списать в этом чеке и сколько остаётся деньгами
  const bonusMax = customer && bonusProgram.data ? maxBonusSpend(totals.total, customer.bonusBalance, bonusProgram.data.bonusMaxSpendBp) : 0;
  const bonus = Math.min(bonusUse, bonusMax);
  const due = totals.total - bonus;

  const pickCustomer = (c: PosCustomer | null) => {
    setCustomer(c);
    setBonusUse(0);
    // персональная скидка ставится сама если она больше уже выбранной
    if (c?.discountBp) setDiscountPct((d) => Math.max(d, Math.floor(c.discountBp / 100)));
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) => (category === "all" || p.category === category) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)),
    );
  }, [query, category, PRODUCTS]);

  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const add = useCallback(
    (p: Product) => {
      // подсвечиваем плитку на миг, чтобы было видно что товар попал в чек
      setFlash(p.id);
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(null), 350);
      setLines((ls) => {
        const cur = ls.find((l) => l.id === p.id);
        const nextQty = (cur?.qty ?? 0) + 1;
        if (nextQty > (stock.get(p.id) ?? 0)) {
          toast({ tone: "warn", title: t("pos.minusStock"), description: t("pos.minusStockText", { name: p.name, n: stock.get(p.id) ?? 0, unit: p.unit }) });
        }
        return cur ? ls.map((l) => (l.id === p.id ? { ...l, qty: nextQty } : l)) : [...ls, { id: p.id, qty: 1 }];
      });
    },
    [stock, toast, t],
  );

  const setQty = (id: string, qty: number) => setLines((ls) => (qty <= 0 ? ls.filter((l) => l.id !== id) : ls.map((l) => (l.id === id ? { ...l, qty } : l))));

  const clear = () => {
    setLines([]);
    setDiscountPct(0);
    setCustomer(null);
    setBonusUse(0);
  };

  const park = useCallback(() => {
    if (!lines.length) return;
    const at = new Date().toLocaleTimeString(dateLocale, { hour: "2-digit", minute: "2-digit" });
    setParked((ps) => [...ps, { id: Date.now(), lines, discountPct, at, customer }]);
    clear();
    setCartOpen(false);
    toast({ title: t("pos.parkedToast"), description: t("pos.parkedToastText") });
  }, [lines, discountPct, customer, toast, t, dateLocale]);

  const restore = (pk: Parked) => {
    if (lines.length) {
      toast({ tone: "warn", title: t("pos.finishFirst"), description: t("pos.finishFirstText") });
      return;
    }
    setLines(pk.lines);
    setDiscountPct(pk.discountPct);
    setCustomer(pk.customer ?? null);
    setParked((ps) => ps.filter((x) => x.id !== pk.id));
    setParkedOpen(false);
  };

  const openPay = useCallback(() => {
    if (!lines.length) return;
    if (!demo && !shift) {
      setShiftOpen(true);
      return;
    }
    saleIdRef.current = crypto.randomUUID();
    setBonusUse(0);
    setMethod("cash");
    setReceived("");
    setDone(null);
    setCartOpen(false);
    setPayOpen(true);
  }, [lines.length, demo, shift]);

  const receivedTiyn = Math.round((Number(received.replace(",", ".")) || 0) * 100);
  const cashPart = method === "cash" ? (received ? receivedTiyn : due) : method === "mixed" ? Math.min(receivedTiyn, due) : 0;
  const change = method === "cash" && received ? receivedTiyn - due : 0;
  const payInvalid = method === "cash" && received !== "" && receivedTiyn < due;
  const mixedInvalid = method === "mixed" && (receivedTiyn <= 0 || receivedTiyn >= due);

  const takeStock = () =>
    setStock((s) => {
      const next = new Map(s);
      for (const l of lines) next.set(l.id, (next.get(l.id) ?? 0) - l.qty);
      return next;
    });

  const confirm = async () => {
    if (payInvalid || mixedInvalid || busy) return;
    if (demo || !register) {
      // демо: чек остаётся в браузере, в отчёты не идёт
      takeStock();
      setDone({ number: String(receiptNo).padStart(6, "0"), total: totals.total, change: Math.max(change, 0), method, fiscalSign: String(2_860_000_000 + receiptNo * 7919) });
      setReceiptNo((n) => n + 1);
      return;
    }
    const payments =
      method === "mixed"
        ? [
            { method: "CASH" as const, amount: cashPart },
            { method: "CARD" as const, amount: due - cashPart },
          ]
        : [{ method: method === "cash" ? ("CASH" as const) : method === "card" ? ("CARD" as const) : ("KASPI_QR" as const), amount: due }];
    setBusy(true);
    try {
      const sale = await createSale({
        id: saleIdRef.current,
        registerId: register.id,
        items: lines.map((l) => ({ variantId: l.id, quantity: l.qty })),
        discountPct,
        payments,
        cashReceived: method === "cash" && received ? receivedTiyn : undefined,
        customerId: customer?.id,
        bonusSpend: bonus,
      });
      takeStock();
      setDone({
        id: sale.id,
        number: sale.number,
        total: sale.total,
        change: sale.change,
        method,
        fiscalSign: sale.fiscal?.fiscalSign ?? null,
        offline: sale.fiscal?.status !== "SENT",
        bonusSpent: sale.bonusSpent,
        bonusEarned: sale.bonusEarned,
        customer: sale.customer ? { name: sale.customer.fullName, balance: sale.customer.bonusBalance } : undefined,
      });
      afterChange();
    } catch (e) {
      toast({ tone: "bad", title: t("pos.notPunched"), description: errText(e) });
      if (e instanceof ApiError && (e.code === "shift_closed" || e.code === "payment_mismatch" || e.code === "product_not_found" || e.code === "bonus_too_much")) {
        if (e.code === "bonus_too_much") setBonusUse(0);
        afterChange();
        if (e.code === "shift_closed") {
          setPayOpen(false);
          setShiftOpen(true);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const finish = () => {
    setPayOpen(false);
    setDone(null);
    clear();
    searchRef.current?.focus();
  };

  // горячие клавиши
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

  // сканер штрихкодов вводит код и жмёт Enter
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const q = query.trim();
    const exact = PRODUCTS.find((p) => p.barcode === q || p.sku.toLowerCase() === q.toLowerCase());
    const target = exact ?? (visible.length === 1 ? visible[0] : undefined);
    if (target) {
      if (exact) beep(true);
      add(target);
      setQuery("");
    } else if (q) {
      beep(false);
      toast({ tone: "bad", title: t("pos.notFound"), description: t("pos.barcodeUnknown", { q }) });
    }
  };

  const quickCash = useMemo(() => {
    const v0 = due / 100;
    const set = new Set<number>();
    for (const step of [500, 1000, 2000, 5000, 10000, 20000]) {
      const v = Math.ceil(v0 / step) * step;
      if (v > v0) set.add(v);
    }
    return [...set].slice(0, 4);
  }, [due]);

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
      byId={byId}
      vatRateBp={STORE.vatRateBp}
      customer={customer}
      onCustomer={demo ? undefined : () => setCustomerOpen(true)}
      onRemoveCustomer={() => pickCustomer(null)}
    />
  );

  return (
    <div className="flex h-dvh flex-col bg-bg">
      {/* верхняя панель */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/dashboard" aria-label={t("pos.toCabinet")} title={t("pos.toCabinet")} className="flex size-10 shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
            <ArrowLeft size={20} />
          </Link>
          {demo || !register ? (
            <div className="min-w-0">
              <p className="truncate text-base font-medium text-ink">
                {STORE.register} <span className="font-normal text-ink-3">· {t("pos.shiftNo", { n: STORE.shift })}</span>
              </p>
              <p className="truncate text-xs text-ink-3">
                {STORE.cashier} · {t("pos.openedAt", { t: STORE.shiftOpenedAt })}
              </p>
            </div>
          ) : (
            <button type="button" onClick={() => setShiftOpen(true)} className="min-w-0 rounded-md px-2 py-1 text-left transition-colors duration-150 hover:bg-sunken" title={t("pos.shiftHint")}>
              <p className="truncate text-base font-medium text-ink">
                {register.name}{" "}
                <span className="font-normal text-ink-3">· {shift ? t("pos.shiftNo", { n: shift.number }) : t("pos.shiftClosed")}</span>
              </p>
              <p className="truncate text-xs text-ink-3">{shift ? `${shift.openedBy} · ${t("pos.openedAt", { t: time(shift.openedAt) })}` : t("pos.tapToOpen")}</p>
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          {!demo && register && (
            <Link href="/sales" title={t("pos.salesAndRefunds")} aria-label={t("pos.salesAndRefunds")} className="flex h-10 items-center gap-2 rounded-md px-3 text-base text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
              <Undo2 size={18} />
              <span className="hidden lg:inline">{t("pos.salesAndRefunds")}</span>
            </Link>
          )}
          {!demo && register && (
            <Button variant="ghost" size="md" icon={<Wallet size={18} />} onClick={() => setShiftOpen(true)}>
              <span className="hidden sm:inline">{t("pos.shift")}</span>
              {!shift && <Badge tone="warn">{t("pos.closed")}</Badge>}
            </Button>
          )}
          {demo ? (
            <Badge tone="warn" className="mr-2">{t("pos.demo")}</Badge>
          ) : (
            <span className="mr-2 hidden items-center gap-2 text-sm text-ink-2 md:flex" title={t("pos.testOfdHint")}>
              <span className="size-2 rounded-full bg-warn" />
              {t("pos.testOfd")}
            </span>
          )}
          <Button variant="ghost" size="md" icon={<Clock size={18} />} onClick={() => setParkedOpen(true)}>
            <span className="hidden sm:inline">{t("pos.parked")}</span>
            {parked.length > 0 && <Badge tone="accent">{parked.length}</Badge>}
          </Button>
          <LanguageSwitcher className="hidden sm:block" />
          <span className="hidden md:block">
            <IconButton label={t("pos.fullscreen")} onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>
              <Maximize size={18} />
            </IconButton>
          </span>
          <ThemeToggle />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* каталог */}
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-col gap-3 px-3 pt-3 sm:px-4 sm:pt-4">
            <SearchInput
              big
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              placeholder={t("pos.search")}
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
                  {c !== "all" && <span className="mr-2 inline-block size-2 rounded-full align-middle" style={{ background: catColor(c) }} />}
                  {c === "all" ? t("pos.all") : c}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-28 sm:px-4 lg:pb-4">
            {visible.length === 0 ? (
              <EmptyState icon={<ScanBarcode size={24} />} title={t("pos.notFound")} action={<Button onClick={() => setQuery("")}>{t("pos.clearSearch")}</Button>}>
                {t("pos.notFoundText", { q: query })}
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
                        "relative flex min-h-24 flex-col justify-between gap-3 overflow-hidden rounded-md border bg-surface p-3 pl-4 text-left transition-[color,background-color,border-color,transform,box-shadow] duration-150 active:bg-sunken",
                        inCart ? "border-accent-ink" : "border-line hover:border-line-strong",
                        flash === p.id && "scale-[0.97] bg-accent-soft ring-2 ring-accent",
                      )}
                    >
                      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: catColor(p.category) }} />
                      <span className="line-clamp-2 pr-6 text-base leading-5 text-ink">{p.name}</span>
                      <span className="flex items-end justify-between gap-2">
                        <span className="num text-md font-medium text-ink">{formatMoney(p.price)}</span>
                        <span className={cn("text-xs", left <= 0 ? "text-bad" : left < p.min ? "text-warn" : "text-ink-3")}>{left <= 0 ? t("pos.noStock") : `${formatNumber(left)} ${p.unit}`}</span>
                      </span>
                      {inCart > 0 && <span className="tnum absolute top-2 right-2 flex h-6 min-w-6 items-center justify-center rounded-sm bg-accent px-1.5 text-xs font-semibold text-on-accent">{inCart}</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* чек на компе и планшете */}
        <aside className="hidden w-[400px] shrink-0 flex-col border-l border-line bg-surface lg:flex xl:w-[440px]">{cart}</aside>
      </div>

      {/* телефон: итог и кнопка к чеку внизу под большим пальцем */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        <Button variant="primary" size="xl" block disabled={!lines.length} onClick={() => setCartOpen(true)} className="justify-between">
          <span className="flex items-center gap-2">
            <ShoppingBag size={20} />
            {lines.length ? t("pos.receiptCount", { n: formatNumber(totals.count) }) : t("pos.receiptEmpty")}
          </span>
          <span className="num">{formatMoney(totals.total)}</span>
        </Button>
      </div>

      {!demo && register && (
        <ShiftPanel
          open={shiftOpen}
          onClose={() => setShiftOpen(false)}
          register={register}
          shift={shift}
          canManage={can("pos.shift.manage")}
          canCash={can("pos.cash.manage")}
          onChanged={afterChange}
        />
      )}

      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title={demo ? t("pos.receiptNo", { n: String(receiptNo).padStart(6, "0") }) : t("pos.currentReceipt")} size="md">
        <div className="-mx-5 -my-5 flex min-h-[50dvh] flex-col sm:-mx-6">{cart}</div>
      </Modal>

      {/* скидка */}
      <Modal open={discountOpen} onClose={() => setDiscountOpen(false)} title={t("pos.discountTitle")} size="sm">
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
              {v === 0 ? t("pos.none") : v + " %"}
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm text-ink-3">{t("pos.discountNote")}</p>
      </Modal>

      {/* отложенные чеки */}
      <Modal open={parkedOpen} onClose={() => setParkedOpen(false)} title={t("pos.parkedTitle")} size="sm">
        {parked.length === 0 ? (
          <EmptyState className="py-4" icon={<PauseCircle size={24} />} title={t("pos.parkedEmpty")}>
            {t("pos.parkedEmptyText")}
          </EmptyState>
        ) : (
          <ul className="-my-2 flex flex-col">
            {parked.map((pk) => {
              const pt = calc(pk.lines, pk.discountPct, byId, STORE.vatRateBp);
              return (
                <li key={pk.id} className="border-b border-line last:border-0">
                  <button type="button" onClick={() => restore(pk)} className="flex h-16 w-full items-center justify-between gap-3 text-left">
                    <span>
                      <span className="block text-base text-ink">
                        {t("pos.pcs", { n: formatNumber(pt.count) })} · {byId.get(pk.lines[0]!.id)!.name.split(" ").slice(0, 2).join(" ")}…
                      </span>
                      <span className="block text-xs text-ink-3">{t("pos.parkedAt", { t: pk.at })}</span>
                    </span>
                    <span className="num text-md font-medium">{formatMoney(pt.total)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      {/* оплата */}
      <Modal
        open={payOpen}
        onClose={done ? finish : () => setPayOpen(false)}
        title={done ? t("pos.receiptDone", { n: done.number }) : t("pos.payment")}
        description={done ? `${t(METHOD_KEY[done.method])} · ${formatMoney(done.total)}` : undefined}
        size="md"
        footer={
          done ? (
            <Button variant="primary" size="lg" block onClick={finish}>
              {t("pos.newReceipt")}
              <Kbd onAccent desktopOnly className="ml-1">Enter</Kbd>
            </Button>
          ) : (
            <Button variant="primary" size="xl" block disabled={payInvalid || mixedInvalid || busy} onClick={() => void confirm()} icon={<Check size={20} />} aria-busy={busy}>
              {busy ? t("pos.punching") : t("pos.punch")}
            </Button>
          )
        }
      >
        {done ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-start gap-5">
              <div className="rounded-md border border-line bg-surface p-2 text-ink">
                <PseudoQr seed={done.fiscalSign ?? done.number} size={104} />
              </div>
              <dl className="flex min-w-0 flex-1 flex-col text-base">
                {done.change > 0 && (
                  <div className="mb-2 border-b border-line pb-3">
                    <dt className="text-sm text-ink-2">{t("pos.change")}</dt>
                    <dd className="num text-xl font-semibold text-ink">{formatMoney(done.change)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-2">{t("pos.fiscalSign")}</dt>
                  <dd className="code text-ink">{done.fiscalSign ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-ink-2">{t("pos.ofd")}</dt>
                  <dd className={done.offline ? "text-warn" : "text-ink"}>{done.offline ? t("pos.ofdOffline") : t("pos.ofdOk")}</dd>
                </div>
                {!demo && (
                  <div className="flex justify-between gap-3 py-1">
                    <dt className="text-ink-2">{t("pos.saved")}</dt>
                    <dd className="text-ink">{t("pos.savedWhere")}</dd>
                  </div>
                )}
                {done.customer && (
                  <div className="mt-2 border-t border-line pt-2">
                    <dt className="text-sm text-ink-2">{done.customer.name}</dt>
                    <dd className="text-base text-ink">
                      {done.bonusSpent ? t("pos.bonusSpent", { n: formatNumber(done.bonusSpent / 100) }) : ""}
                      {done.bonusEarned ? <span className="text-ok">{t("pos.bonusEarned", { n: formatNumber(done.bonusEarned / 100) })}</span> : t("pos.bonusNone")}
                      <span className="block text-sm text-ink-3">{t("pos.bonusBalance", { n: formatNumber(done.customer.balance / 100) })}</span>
                    </dd>
                  </div>
                )}
              </dl>
            </div>
            <ReceiptActions saleId={done.id} demoReceipt={demo ? {
              number: done.number, type: "SALE", completedAt: new Date().toISOString(),
              organization: { name: STORE.org, legalName: null, bin: null, address: null, timezone: "Asia/Almaty" },
              register: STORE.register, registrationNumber: null, serialNumber: null, cashier: STORE.cashier,
              total: done.total, vat: totals.vat, discount: totals.discount, change: done.change, bonusSpent: 0,
              items: lines.map(l => { const p = byId.get(l.id)!; return { name: p.name, quantity: l.qty, unitName: p.unit, price: p.price, total: Math.round(p.price * l.qty * (1 - discountPct / 100)), vatRateBp: STORE.vatRateBp }; }),
              payments: [{ method: method === "cash" ? "CASH" : method === "kaspi" ? "KASPI_QR" : "CARD", amount: done.total }],
              fiscal: { provider: "MOCK", status: "SENT", fiscalSign: done.fiscalSign, qrUrl: null },
            } : undefined} />
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {customer && bonusMax > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-strong px-4 py-3">
                <span className="text-base text-ink-2">
                  {customer.fullName}: {t("pos.bonuses", { n: formatNumber(customer.bonusBalance / 100) })}
                  <span className="block text-xs text-ink-3">{t("pos.bonusCan", { n: formatNumber(bonusMax / 100) })}</span>
                </span>
                {bonus > 0 ? (
                  <Button size="sm" onClick={() => (setBonusUse(0), setReceived(""))}>
                    {t("pos.bonusSkip")}
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" onClick={() => (setBonusUse(bonusMax), setReceived(""))}>
                    {t("pos.bonusUse", { n: formatNumber(bonusMax / 100) })}
                  </Button>
                )}
              </div>
            )}
            <div className="flex items-baseline justify-between border-b border-line pb-4">
              <span className="text-base text-ink-2">
                {t("pos.due")}
                {bonus > 0 && (
                  <span className="block text-xs text-ink-3">
                    {t("pos.dueMinusBonus", { total: formatMoney(totals.total), b: formatMoney(bonus) })}
                  </span>
                )}
              </span>
              <span className="num text-2xl font-semibold tracking-tight text-ink">{formatMoney(due)}</span>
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
                { value: "cash", label: (<><Banknote size={18} className="hidden sm:block" />{t("pos.cash")}</>) },
                { value: "card", label: (<><CreditCard size={18} className="hidden sm:block" />{t("pos.card")}</>) },
                { value: "kaspi", label: (<><QrCode size={18} className="hidden sm:block" />Kaspi</>) },
                { value: "mixed", label: (<><Split size={18} className="hidden sm:block" />{t("pos.mixedShort")}</>) },
              ]}
            />

            {method === "cash" && (
              <>
                <Field label={t("pos.received")} error={payInvalid ? t("pos.notEnough", { x: formatMoney(due - receivedTiyn) }) : undefined} hint={t("pos.noChangeHint")}>
                  <Input numeric inputMode="decimal" className="h-14 text-lg" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^\d.,]/g, ""))} placeholder={formatMoney(due, { currency: false })} invalid={payInvalid} />
                </Field>
                <div className="grid grid-cols-4 gap-2">
                  {quickCash.map((v) => (
                    <button key={v} type="button" onClick={() => setReceived(String(v))} className="num h-12 rounded-md border border-line-strong bg-surface text-base text-ink transition-colors duration-150 hover:bg-sunken">
                      {formatNumber(v)}
                    </button>
                  ))}
                </div>
                <div className="flex items-baseline justify-between border-t border-line pt-4">
                  <span className="text-base text-ink-2">{t("pos.change")}</span>
                  <span className="num text-xl font-semibold text-ink">{formatMoney(Math.max(change, 0))}</span>
                </div>
              </>
            )}

            {method === "card" && <p className="border-l-2 border-line-strong py-1 pl-4 text-base text-ink-2">{t("pos.cardText", { x: formatMoney(due) })}</p>}

            {method === "kaspi" && (
              <div className="flex items-center gap-5">
                <div className="rounded-md border border-line bg-surface p-2 text-ink">
                  <PseudoQr seed={"kaspi" + due} size={120} />
                </div>
                <p className="text-base text-ink-2">{t("pos.kaspiText", { x: formatMoney(due) })}</p>
              </div>
            )}

            {method === "mixed" && (
              <>
                <Field label={t("pos.inCash")} error={mixedInvalid && received ? t("pos.mixedInvalid") : undefined}>
                  <Input numeric inputMode="decimal" className="h-14 text-lg" value={received} onChange={(e) => setReceived(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="0" />
                </Field>
                <div className="flex items-baseline justify-between border-t border-line pt-4">
                  <span className="text-base text-ink-2">{t("pos.restByCard")}</span>
                  <span className="num text-xl font-semibold text-ink">{formatMoney(due - cashPart)}</span>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {!demo && <CustomerPicker open={customerOpen} onClose={() => setCustomerOpen(false)} onPick={(c) => (pickCustomer(c), setCustomerOpen(false))} canCreate={can("crm.customer.manage")} />}
    </div>
  );
}

// покупатель: поиск по телефону, имени или карте (сканер карты = код + Enter), быстро создать
function CustomerPicker({ open, onClose, onPick, canCreate }: { open: boolean; onClose: () => void; onPick: (c: PosCustomer) => void; canCreate: boolean }) {
  const { t } = useI18n();
  const errText = useErrText();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) (setQuery(""), setQ(""), setCreating(false), setError(null));
  }, [open]);
  useEffect(() => {
    const timer = setTimeout(() => setQ(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const found = useQuery({ queryKey: ["customers", "pos", q], queryFn: () => api<{ items: PosCustomer[] }>(`/customers?limit=8&q=${encodeURIComponent(q)}`), enabled: open && q.length >= 2 });
  const items = found.data?.items ?? [];

  const startCreate = () => {
    const digits = query.replace(/\D/g, "");
    setPhone(digits.length >= 10 ? query.trim() : "");
    setName(digits.length >= 10 ? "" : query.trim());
    setCreating(true);
    setError(null);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError(t("pos.customerName"));
    const p = phone.trim() ? phoneSchema.safeParse(phone) : null;
    if (p && !p.success) return setError(p.error.issues[0]!.message);
    setBusy(true);
    try {
      const c = await api<PosCustomer>("/customers", { body: { fullName: name.trim(), phone: p?.data ?? null } });
      onPick(c);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={creating ? t("pos.newCustomer") : t("pos.customer")} size="sm">
      {creating ? (
        <form className="flex flex-col gap-4" onSubmit={(e) => void create(e)}>
          <Field label={t("pos.name")}>
            <Input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="Айгуль" autoFocus />
          </Field>
          <Field label={t("pos.phone")} optional hint={t("pos.phoneHint")}>
            <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+7 700 000 00 00" />
          </Field>
          {error && <p className="text-base text-bad">{error}</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => setCreating(false)}>
              {t("common.back")}
            </Button>
            <Button size="lg" variant="primary" type="submit" disabled={busy}>
              {busy ? t("common.saving") : t("common.add")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <SearchInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && items.length === 1) onPick(items[0]!);
            }}
            placeholder={t("pos.customerSearch")}
            autoFocus
          />
          {q.length >= 2 && !found.isLoading && items.length === 0 && <p className="py-2 text-base text-ink-3">{t("pos.nobody")}</p>}
          <ul className="-mx-1 flex max-h-80 flex-col overflow-y-auto">
            {items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(c)} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2.5 text-left hover:bg-sunken">
                  <span className="min-w-0">
                    <span className="block truncate text-base text-ink">{c.fullName}</span>
                    <span className="block text-xs text-ink-3">{c.phone ?? t("pos.noPhone")}</span>
                  </span>
                  <span className="num shrink-0 text-sm text-ink-2">{t("pos.bonusShort", { n: formatNumber(c.bonusBalance / 100) })}</span>
                </button>
              </li>
            ))}
          </ul>
          {canCreate && (
            <Button icon={<UserPlus size={18} />} onClick={startCreate}>
              {t("pos.newCustomer")}
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

// смена: открыть, X-отчёт, внести/изъять наличку, закрыть с Z-отчётом
function ShiftPanel({
  open,
  onClose,
  register,
  shift,
  canManage,
  canCash,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  register: PosRegister;
  shift: PosShift | null;
  canManage: boolean;
  canCash: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const time = useTime();
  const errText = useErrText();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"x" | "in" | "out" | "close">("x");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zReport, setZReport] = useState<PosShift | null>(null);

  const reset = (m: typeof mode = "x") => {
    setMode(m);
    setAmount("");
    setReason("");
    setError(null);
  };
  const close = () => {
    reset();
    setZReport(null);
    onClose();
  };

  const run = async (fn: () => Promise<PosShift>, done: (s: PosShift) => void) => {
    setBusy(true);
    setError(null);
    try {
      const s = await fn();
      done(s);
      onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const tiyn = parseTenge(amount);

  // Z-отчёт после закрытия
  if (zReport) {
    const zt = zReport.totals;
    const diff = (zReport.actualCash ?? zt.expectedCash) - zt.expectedCash;
    return (
      <Modal open={open} onClose={close} title={t("shift.closedNo", { n: zReport.number })} description={t("shift.zSent")} size="sm" footer={<Button variant="primary" size="lg" block onClick={close}>{t("common.done")}</Button>}>
        <Report totals={zt} />
        <dl className="mt-3 flex flex-col gap-1 border-t border-line pt-3 text-base">
          <Row label={t("shift.counted")} value={formatMoney(zReport.actualCash ?? zt.expectedCash)} />
          {diff !== 0 && <Row label={diff > 0 ? t("shift.surplus") : t("shift.shortage")} value={formatMoney(Math.abs(diff))} tone={diff > 0 ? "ok" : "bad"} />}
        </dl>
      </Modal>
    );
  }

  if (!shift) {
    return (
      <Modal
        open={open}
        onClose={close}
        title={t("shift.closed")}
        description={`${register.name} · ${register.branch.name}`}
        size="sm"
        footer={
          canManage ? (
            <Button
              variant="primary"
              size="lg"
              block
              disabled={busy || (amount !== "" && tiyn == null)}
              onClick={() => void run(() => openShift(register.id, tiyn ?? 0), (s) => {
                toast({ tone: "ok", title: t("shift.openedToast", { n: s.number }) });
                close();
              })}
            >
              {busy ? t("shift.opening") : t("shift.open")}
            </Button>
          ) : undefined
        }
      >
        {canManage ? (
          <Field label={t("shift.openingCash")} hint={t("shift.openingCashHint")} error={error ?? (amount !== "" && tiyn == null ? t("shift.amountExample") : undefined)}>
            <Input numeric inputMode="decimal" className="h-12 text-lg" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} placeholder="0" autoFocus />
          </Field>
        ) : (
          <p className="text-base text-ink-2">{t("shift.noRight")}</p>
        )}
      </Modal>
    );
  }

  const st = shift.totals;
  return (
    <Modal open={open} onClose={close} title={t("shift.title", { n: shift.number })} description={t("shift.desc", { reg: register.name, t: time(shift.openedAt), who: shift.openedBy })} size="sm">
      {mode === "x" && (
        <>
          <p className="mb-2 text-sm text-ink-3">{t("shift.xReport")}</p>
          <Report totals={st} />
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button size="lg" disabled={!canCash} onClick={() => reset("in")}>
              {t("shift.cashIn")}
            </Button>
            <Button size="lg" disabled={!canCash} onClick={() => reset("out")}>
              {t("shift.cashOut")}
            </Button>
            <Button size="lg" variant="primary" className="col-span-2" disabled={!canManage} onClick={() => { reset("close"); setAmount(String(st.expectedCash / 100)); }}>
              {t("shift.close")}
            </Button>
          </div>
        </>
      )}

      {(mode === "in" || mode === "out") && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!tiyn) return setError(t("shift.amountPositive"));
            void run(() => cashOperation(shift.id, mode === "in" ? "CASH_IN" : "CASH_OUT", tiyn, reason.trim() || undefined), () => {
              toast({ tone: "ok", title: mode === "in" ? t("shift.cashInDone") : t("shift.cashOutDone"), description: formatMoney(tiyn) });
              reset();
            });
          }}
        >
          <p className="text-base text-ink-2">{mode === "in" ? t("shift.cashInText") : t("shift.cashOutText", { x: formatMoney(st.expectedCash) })}</p>
          <Field label={t("shift.amount")} error={error ?? undefined}>
            <Input numeric inputMode="decimal" className="h-12 text-lg" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} placeholder="0" autoFocus />
          </Field>
          <Field label={t("shift.reason")} optional>
            <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder={mode === "in" ? t("shift.reasonIn") : t("shift.reasonOut")} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => reset()}>
              {t("common.back")}
            </Button>
            <Button size="lg" variant="primary" type="submit" disabled={busy}>
              {mode === "in" ? t("shift.cashIn") : t("shift.cashOut")}
            </Button>
          </div>
        </form>
      )}

      {mode === "close" && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (amount !== "" && tiyn == null) return setError(t("shift.amountExample"));
            void run(() => closeShift(shift.id, tiyn ?? undefined), (s) => setZReport(s));
          }}
        >
          <p className="text-base text-ink-2">{t("shift.closeText", { x: formatMoney(st.expectedCash) })}</p>
          <Field label={t("shift.actual")} error={error ?? undefined}>
            <Input numeric inputMode="decimal" className="h-12 text-lg" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,\s]/g, ""))} autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={() => reset()}>
              {t("common.back")}
            </Button>
            <Button size="lg" variant="primary" type="submit" disabled={busy}>
              {busy ? t("shift.closing") : t("shift.closeShort")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "ok" | "bad" }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-2">{label}</dt>
      <dd className={cn("num", tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : "text-ink")}>{value}</dd>
    </div>
  );
}

function Report({ totals: r }: { totals: PosShift["totals"] }) {
  const { t } = useI18n();
  return (
    <dl className="flex flex-col gap-1 text-base">
      <Row label={t("report.receipts")} value={formatNumber(r.receipts)} />
      <Row label={(r.refunds ?? 0) > 0 ? t("report.revenueNet") : t("report.revenue")} value={formatMoney(r.revenue)} />
      <Row label={t("report.cash")} value={formatMoney(r.byMethod.CASH)} />
      <Row label={t("report.card")} value={formatMoney(r.byMethod.CARD)} />
      <Row label="Kaspi QR" value={formatMoney(r.byMethod.KASPI_QR)} />
      {(r.refunds ?? 0) > 0 && <Row label={t("report.refunds", { n: r.refunds })} value={`−${formatMoney(r.refundTotal)}`} tone="bad" />}
      {(r.refundByMethod?.CASH ?? 0) > 0 && <Row label={`  ${t("report.refundsCash")}`} value={`−${formatMoney(r.refundByMethod.CASH)}`} />}
      {r.discount > 0 && <Row label={t("report.discounts")} value={formatMoney(r.discount)} />}
      {r.vat > 0 && <Row label={t("report.vat")} value={formatMoney(r.vat)} />}
      <div className="my-1 border-t border-line" />
      <Row label={t("report.opening")} value={formatMoney(r.openingCash)} />
      {r.cashIn > 0 && <Row label={t("report.cashIn")} value={formatMoney(r.cashIn)} />}
      {r.cashOut > 0 && <Row label={t("report.cashOut")} value={formatMoney(r.cashOut)} />}
      <div className="flex justify-between gap-3 pt-1">
        <dt className="font-medium text-ink">{t("report.inDrawer")}</dt>
        <dd className="num font-semibold text-ink">{formatMoney(r.expectedCash)}</dd>
      </div>
    </dl>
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
  byId,
  vatRateBp,
  customer,
  onCustomer,
  onRemoveCustomer,
}: {
  customer: PosCustomer | null;
  onCustomer?: () => void;
  onRemoveCustomer: () => void;
  byId: Map<string, Product>;
  vatRateBp: number;
  lines: Line[];
  totals: ReturnType<typeof calc>;
  discountPct: number;
  onQty: (id: string, qty: number) => void;
  onClear: () => void;
  onPark: () => void;
  onDiscount: () => void;
  onPay: () => void;
}) {
  const { t } = useI18n();
  const empty = lines.length === 0;
  return (
    <>
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-4">
        {customer ? (
          <span className="flex min-w-0 items-center gap-1">
            <button type="button" onClick={onCustomer} className="min-w-0 rounded-md px-2 py-1 text-left hover:bg-sunken" title={t("pos.changeCustomer")}>
              <span className="block truncate text-base font-medium text-ink">{customer.fullName}</span>
              <span className="block truncate text-xs text-ink-3">
                {t("pos.bonuses", { n: formatNumber(customer.bonusBalance / 100) })}
                {customer.discountBp ? ` · ${t("pos.personalDiscount", { p: customer.discountBp / 100 })}` : ""}
              </span>
            </button>
            <IconButton label={t("pos.removeCustomer")} onClick={onRemoveCustomer}>
              <X size={16} />
            </IconButton>
          </span>
        ) : (
          <button type="button" onClick={onCustomer} disabled={!onCustomer} title={onCustomer ? t("pos.findCustomer") : t("pos.demoUnavailable")} className="flex h-10 items-center gap-2 rounded-md px-2 text-base text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink disabled:opacity-50">
            <UserPlus size={18} />
            {t("pos.customer")}
          </button>
        )}
        <Button variant="ghost" size="sm" disabled={empty} onClick={onClear} icon={<Trash2 size={16} />}>
          {t("pos.clear")}
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {empty ? (
          <EmptyState icon={<ScanBarcode size={24} />} title={t("pos.receiptEmpty")}>
            {t("pos.receiptEmptyText")}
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
                    <button type="button" aria-label={t("pos.less")} onClick={() => onQty(l.id, l.qty - 1)} className="flex size-10 items-center justify-center text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
                      {l.qty === 1 ? <Trash2 size={16} /> : <Minus size={16} />}
                    </button>
                    <span className="num w-8 text-center text-base">{l.qty}</span>
                    <button type="button" aria-label={t("pos.more")} onClick={() => onQty(l.id, l.qty + 1)} className="flex size-10 items-center justify-center text-ink-2 transition-colors duration-150 hover:bg-sunken hover:text-ink">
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
            <dt className="text-ink-2">{t("pos.subtotal")}</dt>
            <dd className="num text-ink-2">{formatMoney(totals.subtotal)}</dd>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-2">{t("pos.discountPct", { p: discountPct })}</dt>
              <dd className="num text-bad">−{formatMoney(totals.discount)}</dd>
            </div>
          )}
          <div className="mt-2 flex items-baseline justify-between">
            <dt className="text-md font-semibold text-ink">{t("pos.total")}</dt>
            <dd className="num text-2xl font-semibold tracking-tight text-ink pointer-coarse:text-3xl">{formatMoney(totals.total)}</dd>
          </div>
          <div className="flex justify-between text-xs text-ink-3">
            <dt>{vatRateBp ? t("pos.vatIncl", { p: vatRateBp / 100 }) : t("pos.noVat")}</dt>
            <dd className="num">{formatMoney(totals.vat)}</dd>
          </div>
        </dl>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button size="lg" disabled={empty} onClick={onPark} icon={<PauseCircle size={18} />}>
            {t("pos.park")}
            <Kbd desktopOnly className="ml-1">F8</Kbd>
          </Button>
          <Button size="lg" disabled={empty} onClick={onDiscount} icon={<Percent size={18} />}>
            {t("pos.discount")}
            <Kbd desktopOnly className="ml-1">F4</Kbd>
          </Button>
        </div>
        {/* на планшете и телефоне кнопка выше и с суммой: кассир видит, на сколько пробивает */}
        <Button variant="primary" size="xl" block disabled={empty} onClick={onPay} className="mt-2 justify-between pointer-coarse:h-16 pointer-coarse:text-lg">
          <span className="flex items-center gap-2">
            {t("pos.pay")}
            <Kbd onAccent desktopOnly className="ml-1">F9</Kbd>
          </span>
          {!empty && <span className="num font-semibold">{formatMoney(totals.total)}</span>}
        </Button>
      </div>
    </>
  );
}
