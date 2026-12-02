"use client";
import { StockTransfers } from "@/components/stock-transfers";

import { useEffect, useMemo, useState } from "react";
import { UrlParams } from "@/lib/url-params";
import { ArrowDownToLine, PackagePlus, PackageSearch, PlayCircle, Plus, Upload } from "lucide-react";
import { Badge, Button, cn, EmptyState, formatMoney, formatNumber, formatPercent, Modal, SearchInput, Select, Skeleton, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { AddProductModal } from "@/components/add-product";
import { PageHeader } from "@/components/app-shell";
import { StockDocs } from "@/components/stock-docs";
import { ApiError } from "@/lib/api";
import { useStoreData } from "@/lib/catalog";
import { useDemo } from "@/lib/demo";
import type { Product } from "@/lib/mock";
import { useSession } from "@/lib/session";
import { useStockMsg } from "@/lib/messages/stock";

type StockT = ReturnType<typeof useStockMsg>["t"];

type Tab = "balances" | "receipts" | "transfers" | "writeoffs" | "inventory";

function level(p: Product, t: StockT): { tone: "bad" | "warn" | "neutral"; label: string } | null {
  if (p.stock <= 0) return { tone: "bad", label: t("outOfStock") };
  if (p.stock < p.min) return { tone: "warn", label: t("belowMin") };
  return null;
}

const markup = (p: Product) => (p.cost > 0 ? formatPercent((p.price - p.cost) / p.cost, 0) : "—");

function ProductCard({ p, demo }: { p: Product; demo: boolean }) {
  const { t } = useStockMsg();
  const rows: [string, string, boolean][] = [
    [t("sku"), p.sku, true],
    [t("barcode"), p.barcode || "—", true],
    ...(p.ntin ? ([[t("ntin"), p.ntin, true]] as [string, string, boolean][]) : []),
    [t("category"), p.category, false],
    [t("unit"), p.unit, false],
  ];
  const warehouses = demo
    ? [
        { name: t("demoHall"), qty: Math.ceil(p.stock * 0.6) },
        { name: t("demoBack"), qty: Math.floor(p.stock * 0.4) },
        { name: t("demoDorm"), qty: Math.round(p.min * 0.8) },
      ]
    : [{ name: t("mainWarehouse"), qty: p.stock }];
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-3 border-y border-line py-4">
        <div>
          <p className="text-xs text-ink-3">{t("price")}</p>
          <p className="num mt-1 text-md font-medium">{formatMoney(p.price)}</p>
        </div>
        <div className="border-l border-line pl-4">
          <p className="text-xs text-ink-3">{t("cost")}</p>
          <p className="num mt-1 text-md font-medium">{formatMoney(p.cost)}</p>
        </div>
        <div className="border-l border-line pl-4">
          <p className="text-xs text-ink-3">{t("markup")}</p>
          <p className="num mt-1 text-md font-medium">{markup(p)}</p>
        </div>
      </div>
      <dl className="flex flex-col">
        {rows.map(([k, v, code]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
            <dt className="text-ink-2">{k}</dt>
            <dd className={cn("text-ink", code && "code")}>{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="mb-1 text-sm font-semibold text-ink">{t("byWarehouse")}</h3>
        {warehouses.map((w) => (
          <div key={w.name} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
            <span className="text-ink-2">{w.name}</span>
            <span className="num text-ink">
              {formatNumber(w.qty)} {p.unit}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function StockPage() {
  const toast = useToast();
  const { can } = useSession();
  const { t } = useStockMsg();
  const { demo, products: PRODUCTS, isLoading, error, refetch } = useStoreData();
  const { setDemo } = useDemo();
  const CATEGORIES = useMemo(() => [...new Set(PRODUCTS.map((p) => p.category))].sort(), [PRODUCTS]);
  const canManage = can("catalog.product.manage");
  const [tab, setTab] = useState<Tab>("balances");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [onlyLow, setOnlyLow] = useState(false);
  const [open, setOpen] = useState<Product | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  // из поиска по кабинету приходит ?q=название&open=id - фильтруем и открываем карточку, когда товары загрузятся
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (!openId) return;
    const p = PRODUCTS.find((x) => x.id === openId);
    if (p) {
      setTab("balances");
      setOpen(p);
      setOpenId(null);
      // убираем open= из адреса, чтобы после обновления страницы карточка не открывалась снова
      const url = new URL(window.location.href);
      url.searchParams.delete("open");
      window.history.replaceState(window.history.state, "", url.pathname + url.search);
    }
  }, [openId, PRODUCTS]);


  const lowCount = PRODUCTS.filter((p) => p.stock < p.min).length;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) =>
        (category === "all" || p.category === category) &&
        (!onlyLow || p.stock < p.min) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)),
    );
  }, [query, category, onlyLow, PRODUCTS]);

  const totalCost = rows.reduce((s, p) => s + p.cost * p.stock, 0);
  const totalRetail = rows.reduce((s, p) => s + p.price * p.stock, 0);

  const reset = () => {
    setQuery("");
    setCategory("all");
    setOnlyLow(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <UrlParams
        onChange={(p) => {
          const q = p.get("q");
          if (q !== null) setQuery(q);
          const o = p.get("open");
          if (o) setOpenId(o);
        }}
      />
      <PageHeader
        title={t("title")}
        sub={demo ? t("subDemo", { n: PRODUCTS.length }) : t("sub", { n: PRODUCTS.length })}
        actions={
          <>
            <Button variant="ghost" icon={<Upload size={16} />} onClick={() => toast({ tone: "info", title: t("importTitle"), description: t("importText") })}>
              {t("import")}
            </Button>
            {!demo && can("stock.document.manage") && PRODUCTS.length > 0 && (
              <Button icon={<ArrowDownToLine size={16} />} onClick={() => setTab("receipts")}>
                {t("tab.receipts")}
              </Button>
            )}
            {canManage && !demo && (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
                {t("product")}
              </Button>
            )}
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "balances", label: t("tab.balances") },
          { value: "receipts", label: t("tab.receipts") },
          { value: "writeoffs", label: t("tab.writeoffs") },
          { value: "inventory", label: t("tab.inventory") },
          { value: "transfers", label: t("tab.transfers") },
        ]}
      />

      {tab !== "balances" && demo ? (
        <EmptyState icon={<PackageSearch size={24} />} title={t("demoDocs")}>
          {t("demoDocsText")}
        </EmptyState>
      ) : tab === "transfers" ? (
        <StockTransfers products={PRODUCTS} canCreate={can("stock.document.manage")} />
      ) : tab === "receipts" || tab === "writeoffs" || tab === "inventory" ? (
        <StockDocs
          key={tab}
          type={tab === "receipts" ? "RECEIPT" : tab === "writeoffs" ? "WRITE_OFF" : "INVENTORY"}
          products={PRODUCTS}
          canCreate={can(tab === "inventory" ? "stock.inventory.manage" : "stock.document.manage")}
        />
      ) : tab === "balances" && isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : tab === "balances" && !!error ? (
        <EmptyState title={t("loadFailed")} action={<Button onClick={refetch}>{t("retry")}</Button>}>
          {error instanceof ApiError ? error.message : t("checkNetwork")}
        </EmptyState>
      ) : tab === "balances" && PRODUCTS.length === 0 ? (
        <EmptyState
          icon={<PackagePlus size={24} />}
          title={t("noProducts")}
          action={
            canManage && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
                  {t("addOwn")}
                </Button>
                {/* попробовать - через демо, настоящий склад не засоряем */}
                <Button icon={<PlayCircle size={16} />} onClick={() => setDemo(true)}>
                  {t("tryDemo")}
                </Button>
              </div>
            )
          }
        >
          {t("noProductsText")}
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} className="w-full sm:w-80" />
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("category")} className="w-full sm:w-48">
              <option value="all">{t("allCategories")}</option>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
            <button
              type="button"
              aria-pressed={onlyLow}
              onClick={() => setOnlyLow((v) => !v)}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-md border px-3 text-base transition-colors duration-150",
                onlyLow ? "border-warn bg-warn-soft text-warn" : "border-line-strong bg-surface text-ink-2 hover:bg-sunken",
              )}
            >
              {t("belowMin")}
              <span className="tnum text-sm">{lowCount}</span>
            </button>
          </div>

          {rows.length === 0 ? (
            <EmptyState icon={<PackageSearch size={24} />} title={t("nothing")} action={<Button onClick={reset}>{t("resetFilters")}</Button>}>
              {t("nothingText", { q: query || category })}
            </EmptyState>
          ) : (
            <>
              {/* комп и планшет - таблица */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <thead>
                    <tr>
                      <Th>{t("name")}</Th>
                      <Th>{t("category")}</Th>
                      <Th align="right">{t("stock")}</Th>
                      <Th align="right">{t("min")}</Th>
                      <Th align="right">{t("cost")}</Th>
                      <Th align="right">{t("price")}</Th>
                      <Th align="right">{t("markup")}</Th>
                      <Th align="right">{t("stockSum")}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const lv = level(p, t);
                      return (
                        <Tr key={p.id} interactive onClick={() => setOpen(p)}>
                          <Td>
                            <span className="block text-ink">{p.name}</span>
                            <span className="code block text-xs text-ink-3">{p.sku}</span>
                          </Td>
                          <Td className="text-ink-2">{p.category}</Td>
                          <Td align="right">
                            <span className="inline-flex items-center gap-2">
                              {lv && <Badge tone={lv.tone}>{lv.label}</Badge>}
                              <span className={cn("num", lv?.tone === "bad" && "text-bad", lv?.tone === "warn" && "text-warn")}>
                                {formatNumber(p.stock)} {p.unit}
                              </span>
                            </span>
                          </Td>
                          <Td num className="text-ink-3">
                            {p.min}
                          </Td>
                          <Td num className="text-ink-2">
                            {formatMoney(p.cost)}
                          </Td>
                          <Td num>{formatMoney(p.price)}</Td>
                          <Td num className="text-ink-2">
                            {markup(p)}
                          </Td>
                          <Td num>{formatMoney(p.cost * p.stock)}</Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line-strong">
                      <Td colSpan={7} className="text-ink-2">
                        {t("totalLine", { n: rows.length })} <span className="num text-ink">{formatMoney(totalRetail)}</span>
                      </Td>
                      <Td num className="font-medium">
                        {formatMoney(totalCost)}
                      </Td>
                    </tr>
                  </tfoot>
                </Table>
              </div>

              {/* телефон - список */}
              <ul className="flex flex-col border-t border-line md:hidden">
                {rows.map((p) => {
                  const lv = level(p, t);
                  return (
                    <li key={p.id}>
                      <button type="button" onClick={() => setOpen(p)} className="flex w-full items-start justify-between gap-3 border-b border-line py-3 text-left">
                        <span className="min-w-0">
                          <span className="block text-base text-ink">{p.name}</span>
                          <span className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                            <span className="code">{p.sku}</span>
                            {lv && <Badge tone={lv.tone}>{lv.label}</Badge>}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className={cn("num block text-base", lv?.tone === "bad" && "text-bad", lv?.tone === "warn" && "text-warn")}>
                            {formatNumber(p.stock)} {p.unit}
                          </span>
                          <span className="num block text-xs text-ink-3">{formatMoney(p.price)}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
                <li className="flex justify-between py-3 text-base">
                  <span className="text-ink-2">{t("stockSum")}</span>
                  <span className="num font-medium">{formatMoney(totalCost)}</span>
                </li>
              </ul>
            </>
          )}
        </>
      )}

      <Modal
        side
        open={!!open}
        onClose={() => setOpen(null)}
        title={open?.name ?? ""}
        description={open ? t("inBranch", { n: formatNumber(open.stock), u: open.unit }) : undefined}
        footer={
          <>
            <Button onClick={() => setOpen(null)}>{t("close")}</Button>
            {canManage && !demo && (
              <Button
                variant="primary"
                onClick={() => {
                  setEditing(open);
                  setOpen(null);
                }}
              >
                {t("edit")}
              </Button>
            )}
          </>
        }
      >
        {open && <ProductCard p={open} demo={demo} />}
      </Modal>
      <AddProductModal open={adding} onClose={() => setAdding(false)} categories={CATEGORIES} />
      <AddProductModal open={!!editing} onClose={() => setEditing(null)} categories={CATEGORIES} product={editing} />
    </div>
  );
}
