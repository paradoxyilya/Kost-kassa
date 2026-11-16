"use client";

import { useMemo, useState } from "react";
import { ArrowDownToLine, PackageSearch, Plus, Upload } from "lucide-react";
import { Badge, Button, cn, EmptyState, formatMoney, formatNumber, formatPercent, Modal, SearchInput, Select, Table, Tabs, Td, Th, Tr, useToast } from "@kassa/ui";
import { PageHeader } from "@/components/app-shell";
import { CATEGORIES, PRODUCTS, type Product } from "@/lib/mock";

type Tab = "balances" | "receipts" | "transfers" | "writeoffs" | "inventory";

function level(p: Product): { tone: "bad" | "warn" | "neutral"; label: string } | null {
  if (p.stock <= 0) return { tone: "bad", label: "Нет в наличии" };
  if (p.stock < p.min) return { tone: "warn", label: "Ниже минимума" };
  return null;
}

function ProductCard({ p }: { p: Product }) {
  const rows: [string, string][] = [
    ["Артикул", p.sku],
    ["Штрихкод", p.barcode],
    ["Категория", p.category],
    ["Единица", p.unit],
  ];
  const warehouses = [
    { name: "Абая, 52 — торговый зал", qty: Math.ceil(p.stock * 0.6) },
    { name: "Абая, 52 — подсобка", qty: Math.floor(p.stock * 0.4) },
    { name: "Сейфуллина, 410", qty: Math.round(p.min * 0.8) },
  ];
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-3 border-y border-line py-4">
        <div>
          <p className="text-xs text-ink-3">Цена</p>
          <p className="num mt-1 text-md font-medium">{formatMoney(p.price)}</p>
        </div>
        <div className="border-l border-line pl-4">
          <p className="text-xs text-ink-3">Себестоимость</p>
          <p className="num mt-1 text-md font-medium">{formatMoney(p.cost)}</p>
        </div>
        <div className="border-l border-line pl-4">
          <p className="text-xs text-ink-3">Наценка</p>
          <p className="num mt-1 text-md font-medium">{formatPercent((p.price - p.cost) / p.cost, 0)}</p>
        </div>
      </div>
      <dl className="flex flex-col">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-line py-2.5 last:border-0">
            <dt className="text-ink-2">{k}</dt>
            <dd className={cn("text-ink", (k === "Артикул" || k === "Штрихкод") && "code")}>{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="mb-1 text-sm font-semibold text-ink">Остатки по складам</h3>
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
  const [tab, setTab] = useState<Tab>("balances");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [onlyLow, setOnlyLow] = useState(false);
  const [open, setOpen] = useState<Product | null>(null);

  const lowCount = PRODUCTS.filter((p) => p.stock < p.min).length;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PRODUCTS.filter(
      (p) =>
        (category === "all" || p.category === category) &&
        (!onlyLow || p.stock < p.min) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)),
    );
  }, [query, category, onlyLow]);

  const totalCost = rows.reduce((s, p) => s + p.cost * p.stock, 0);
  const totalRetail = rows.reduce((s, p) => s + p.price * p.stock, 0);

  const reset = () => {
    setQuery("");
    setCategory("all");
    setOnlyLow(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Товары и склад"
        sub={`${PRODUCTS.length} наименования · 2 склада`}
        actions={
          <>
            <Button variant="ghost" icon={<Upload size={16} />} onClick={() => toast({ tone: "info", title: "Импорт из Excel", description: "Появится на этапе 5 вместе с приходом." })}>
              Импорт
            </Button>
            <Button icon={<ArrowDownToLine size={16} />}>Приход</Button>
            <Button variant="primary" icon={<Plus size={16} />}>
              Товар
            </Button>
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { value: "balances", label: "Остатки" },
          { value: "receipts", label: "Приход", count: 12 },
          { value: "transfers", label: "Перемещения", count: 3 },
          { value: "writeoffs", label: "Списания", count: 1 },
          { value: "inventory", label: "Ревизия" },
        ]}
      />

      {tab !== "balances" ? (
        <EmptyState icon={<PackageSearch size={24} />} title="Документы появятся на этапе 5">
          Здесь будет журнал складских документов. Сейчас в макете готова вкладка «Остатки».
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Название, артикул или штрихкод" className="w-full sm:w-80" />
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Категория" className="w-full sm:w-48">
              <option value="all">Все категории</option>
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
              Ниже минимума
              <span className="tnum text-sm">{lowCount}</span>
            </button>
          </div>

          {rows.length === 0 ? (
            <EmptyState icon={<PackageSearch size={24} />} title="Ничего не нашлось" action={<Button onClick={reset}>Сбросить фильтры</Button>}>
              По запросу «{query || category}» товаров нет. Проверьте написание или уберите фильтры.
            </EmptyState>
          ) : (
            <>
              {/* Десктоп и планшет — таблица */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <thead>
                    <tr>
                      <Th>Наименование</Th>
                      <Th>Категория</Th>
                      <Th align="right">Остаток</Th>
                      <Th align="right">Мин.</Th>
                      <Th align="right">Себестоимость</Th>
                      <Th align="right">Цена</Th>
                      <Th align="right">Наценка</Th>
                      <Th align="right">Сумма остатка</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const lv = level(p);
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
                            {formatPercent((p.price - p.cost) / p.cost, 0)}
                          </Td>
                          <Td num>{formatMoney(p.cost * p.stock)}</Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-line-strong">
                      <Td colSpan={7} className="text-ink-2">
                        Итого по {rows.length} позициям · в розничных ценах <span className="num text-ink">{formatMoney(totalRetail)}</span>
                      </Td>
                      <Td num className="font-medium">
                        {formatMoney(totalCost)}
                      </Td>
                    </tr>
                  </tfoot>
                </Table>
              </div>

              {/* Телефон — список */}
              <ul className="flex flex-col border-t border-line md:hidden">
                {rows.map((p) => {
                  const lv = level(p);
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
                  <span className="text-ink-2">Сумма остатка</span>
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
        description={open ? `${formatNumber(open.stock)} ${open.unit} на складах филиала` : undefined}
        footer={
          <>
            <Button onClick={() => setOpen(null)}>Закрыть</Button>
            <Button variant="primary">Изменить</Button>
          </>
        }
      >
        {open && <ProductCard p={open} />}
      </Modal>
    </div>
  );
}
