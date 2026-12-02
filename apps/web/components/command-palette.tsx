"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Package, ScanLine, Search, Settings, User } from "lucide-react";
import { cn, formatMoney, formatNumber, Kbd } from "@kassa/ui";
import { NAV } from "./app-shell";
import { api } from "@/lib/api";
import { useStoreData } from "@/lib/catalog";
import { useDemo } from "@/lib/demo";
import { useSession } from "@/lib/session";
import { useShellMsg } from "@/lib/messages/shell";
import { useUxMsg } from "@/lib/messages/ux";

type Item = { id: string; group: "pages" | "products" | "customers"; title: string; sub?: string; href: string; icon: React.ReactNode };
type Customer = { id: string; fullName: string; phone: string | null; cardNumber?: string | null };

// без регистра и с ё = е, чтобы «счет» находил «Счёт»
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").trim();

// открывается по Ctrl+K (⌘K) или «/», ищет разделы, товары (по названию, артикулу, штрихкоду) и клиентов
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { t } = useUxMsg();
  const shell = useShellMsg();
  const { can } = useSession();
  const { demo } = useDemo();
  const { products } = useStoreData();
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setActive(0);
    }
  }, [open]);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(q.trim()), 200);
    return () => clearTimeout(timer);
  }, [q]);

  const canCustomers = can("crm.customer.view") && !demo;
  const customers = useQuery({
    queryKey: ["palette", "customers", debounced],
    queryFn: () => api<{ items: Customer[] }>(`/customers?limit=5&q=${encodeURIComponent(debounced)}`),
    enabled: open && canCustomers && debounced.length >= 2,
    staleTime: 10_000,
  });

  const pages: Item[] = useMemo(() => {
    const nav = NAV.flatMap((g) => g.items).map((x) => ({ id: x.href, group: "pages" as const, title: shell.t(x.label), href: x.href, icon: <x.icon size={18} /> }));
    const extra: Item[] = [
      { id: "pos", group: "pages", title: t("go.pos"), href: "/pos", icon: <ScanLine size={18} /> },
      { id: "company", group: "pages", title: t("go.company"), href: "/settings?tab=company", icon: <Settings size={18} /> },
      { id: "locations", group: "pages", title: t("go.locations"), href: "/settings?tab=locations", icon: <Settings size={18} /> },
      { id: "staffSettings", group: "pages", title: t("go.staffSettings"), href: "/settings?tab=staff", icon: <Settings size={18} /> },
      { id: "roles", group: "pages", title: t("go.roles"), href: "/settings?tab=roles", icon: <Settings size={18} /> },
      { id: "integrations", group: "pages", title: t("go.integrations"), href: "/settings?tab=integrations", icon: <Settings size={18} /> },
      { id: "plan", group: "pages", title: t("go.plan"), href: "/settings?tab=plan", icon: <Settings size={18} /> },
    ];
    return [...nav, ...extra];
  }, [shell, t]);

  const items: Item[] = useMemo(() => {
    const n = norm(q);
    const pageHits = n ? pages.filter((p) => norm(p.title).includes(n)) : pages.slice(0, 8);
    if (!n) return pageHits;
    const prodHits = products
      .filter((p) => norm(p.name).includes(n) || (p.sku && norm(p.sku).includes(n)) || (p.barcode && p.barcode === q.trim()))
      .slice(0, 6)
      .map<Item>((p) => ({
        id: `p:${p.id}`,
        group: "products",
        title: p.name,
        sub: `${formatMoney(p.price)} · ${t("inStock", { n: `${formatNumber(p.stock, p.stock % 1 ? 2 : 0)} ${p.unit}` })}`,
        href: `/stock?q=${encodeURIComponent(p.name)}&open=${p.id}`,
        icon: <Package size={18} />,
      }));
    const custHits = (debounced === q.trim() ? customers.data?.items ?? [] : []).map<Item>((c) => ({
      id: `c:${c.id}`,
      group: "customers",
      title: c.fullName,
      sub: [c.phone, c.cardNumber].filter(Boolean).join(" · ") || undefined,
      href: `/customers?open=${c.id}`,
      icon: <User size={18} />,
    }));
    return [...pageHits, ...prodHits, ...custHits];
  }, [q, debounced, pages, products, customers.data, t]);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (it: Item | undefined) => {
    if (!it) return;
    onClose();
    router.push(it.href);
  };

  // своя оболочка вместо Modal: нужен поиск сверху без шапки и подвала
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const groups: Item["group"][] = ["pages", "products", "customers"];
  let index = -1;

  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center p-3 pt-[8dvh] sm:p-6 sm:pt-[12dvh]">
      <div className="absolute inset-0 animate-fade bg-overlay" onClick={onClose} aria-hidden />
      <div role="dialog" aria-modal="true" aria-label={t("search")} className="relative flex max-h-[76dvh] w-full max-w-[600px] animate-rise flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-pop">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="shrink-0 text-ink-3" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            placeholder={t("searchPh")}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${active}` : undefined}
            className="h-14 min-w-0 flex-1 bg-transparent text-md text-ink outline-none placeholder:text-ink-3"
          />
          <Kbd desktopOnly>Esc</Kbd>
        </div>
        <ul ref={list} id="palette-list" role="listbox" className="min-h-0 flex-1 overflow-y-auto p-2">
          {items.length === 0 && <li className="px-3 py-8 text-center text-base text-ink-3">{t("nothing", { q: q.trim() })}</li>}
          {groups.map((g) => {
            const rows = items.filter((x) => x.group === g);
            if (!rows.length) return null;
            return (
              <li key={g} role="presentation">
                <p className="px-3 pt-3 pb-1 text-xs font-medium tracking-wide text-ink-3 uppercase">{t(g)}</p>
                <ul role="presentation">
                  {rows.map((it) => {
                    index += 1;
                    const i = index;
                    return (
                      <li
                        key={it.id}
                        id={`palette-${i}`}
                        data-i={i}
                        role="option"
                        aria-selected={i === active}
                        onMouseMove={() => setActive(i)}
                        onClick={() => go(it)}
                        className={cn("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2.5", i === active ? "bg-sunken text-ink" : "text-ink-2")}
                      >
                        <span className={i === active ? "text-accent-ink" : "text-ink-3"}>{it.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-base">{it.title}</span>
                          {it.sub && <span className="block truncate text-sm text-ink-3">{it.sub}</span>}
                        </span>
                        {i === active && <ArrowRight size={16} className="shrink-0 text-ink-3" />}
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
        <p className="hidden border-t border-line px-4 py-2 text-xs text-ink-3 sm:block">{t("navHint")}</p>
      </div>
    </div>
  );
}

// глобальная горячая клавиша: Ctrl+K / ⌘K всегда, «/» — когда курсор не в поле ввода
export function usePaletteHotkey(open: () => void) {
  const cb = useRef(open);
  cb.current = open;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K" || e.code === "KeyK")) {
        e.preventDefault();
        cb.current();
      } else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        cb.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
