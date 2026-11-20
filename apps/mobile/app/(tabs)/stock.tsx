/**
 * Склад: номенклатура с остатками (как раздел «Склад» на сайте), карточка товара и вход в документы —
 * приход, списание, ревизия, перемещение. Новый товар и правка карточки — экран /store/product.
 */
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { Scanner } from "../../src/scanner";
import { markup, type DocType, type StockProduct, useStockMsg } from "../../src/stock";
import { Badge, Btn, Busy, Card, Chips, Empty, ErrorText, Field, IconBtn, Ionicons, Lines, List, Notice, Screen, Sheet, Txt, money, qty, radius, useColors, type IconName } from "../../src/ui";

const PAGE = 60;
const DOCS: { type: DocType; icon: IconName }[] = [
  { type: "RECEIPT", icon: "arrow-down-circle-outline" },
  { type: "WRITE_OFF", icon: "remove-circle-outline" },
  { type: "INVENTORY", icon: "clipboard-outline" },
  { type: "TRANSFER", icon: "swap-horizontal-outline" },
];

export default function Stock() {
  const s = useSession(),
    t = useStockMsg(),
    m = useMsg(),
    c = useColors();
  const canView = s.can("catalog.product.view");
  const canManage = s.can("catalog.product.manage");
  const canDocs = s.can("stock.balance.view");
  const products = useResource<StockProduct[]>("/products", canView, { cache: true });
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [open, setOpen] = useState<StockProduct | null>(null),
    [scanner, setScanner] = useState(false),
    [limit, setLimit] = useState(PAGE);
  const list = products.data ?? [];
  const categories = useMemo(() => [...new Set(list.map((p) => p.category))].sort(), [list]);
  const lowCount = list.filter((p) => p.stock < p.min || p.stock <= 0).length;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter(
      (p) =>
        (filter === "all" || (filter === "__low" ? p.stock < p.min || p.stock <= 0 : p.category === filter)) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode.includes(q)),
    );
  }, [list, query, filter]);
  const totalCost = rows.reduce((sum, p) => sum + (p.cost ?? 0) * Math.max(p.stock, 0), 0);
  const totalRetail = rows.reduce((sum, p) => sum + p.price * Math.max(p.stock, 0), 0);
  const showCost = list.some((p) => p.cost !== null);
  const docs = DOCS.filter((d) => canDocs || (d.type === "INVENTORY" && s.can("stock.inventory.manage")));

  if (!canView)
    return (
      <Screen title={t("title")}>
        {s.can("stock.inventory.manage") ? (
          <Card onPress={() => router.push("/store/inventory")}>
            <Txt weight="700">{m("inv.title")}</Txt>
          </Card>
        ) : (
          <Empty icon="lock-closed-outline" title={t("noView")} />
        )}
      </Screen>
    );

  return (
    <Screen
      title={t("title")}
      subtitle={products.data ? t("sub", { n: list.length }) : undefined}
      right={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <IconBtn icon="scan" label={m("pos.scan")} onPress={() => setScanner(true)} />
          {canManage && <IconBtn icon="add" tone="accent" label={t("add")} onPress={() => router.push("/store/product")} />}
        </View>
      }
    >
      {/* Документы: 2×2 плитки, как вкладки склада на сайте */}
      {docs.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {docs.map((d) => (
            <Pressable
              key={d.type}
              accessibilityRole="button"
              onPress={() => router.push({ pathname: "/store/docs", params: { type: d.type } })}
              style={({ pressed }) => ({ flexBasis: "48%", flexGrow: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: radius.m, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}
            >
              <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name={d.icon} size={20} color={c.accentInk} />
              </View>
              <Txt weight="600" size={15} numberOfLines={1} style={{ flex: 1 }}>
                {t(`${d.type}.title`)}
              </Txt>
            </Pressable>
          ))}
        </View>
      )}

      {products.offline && <Notice tone="warn" icon="cloud-offline-outline">{t("offline")}</Notice>}
      <ErrorText error={products.offline ? null : products.error} />
      {products.loading && !products.data && <Busy />}

      {products.data && list.length === 0 ? (
        <Empty icon="cube-outline" title={t("empty")} text={t("emptyText")} action={canManage ? <Btn title={t("add")} icon="add" onPress={() => router.push("/store/product")} style={{ marginTop: 12, alignSelf: "stretch" }} /> : undefined} />
      ) : (
        products.data && (
          <>
            <Field inCard={false} icon="search" placeholder={t("search")} value={query} onChangeText={(v) => (setQuery(v), setLimit(PAGE))} autoCorrect={false} clearButtonMode="while-editing" />
            <Chips
              scroll
              value={filter}
              onChange={(v) => (setFilter(v), setLimit(PAGE))}
              items={[{ value: "all", label: t("all") }, { value: "__low", label: `${t("low")} · ${lowCount}`, icon: "alert-circle-outline" as IconName }, ...categories.map((x) => ({ value: x, label: x }))]}
            />
            {rows.length === 0 ? (
              <Empty icon="search-outline" title={t("nothing")} action={<Btn title={t("reset")} kind="secondary" onPress={() => (setQuery(""), setFilter("all"))} style={{ marginTop: 12 }} />} />
            ) : (
              <>
                <List>
                  {rows.slice(0, limit).map((p) => {
                    const tone = p.stock <= 0 ? c.bad : p.stock < p.min ? c.warn : c.ink;
                    return (
                      <Pressable key={p.id} accessibilityRole="button" onPress={() => setOpen(p)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 60, opacity: pressed ? 0.6 : 1 })}>
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Txt weight="600" numberOfLines={2}>
                            {p.name}
                          </Txt>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Txt faint size={13} numberOfLines={1} style={{ flexShrink: 1 }}>
                              {p.sku}
                              {p.category !== "Без категории" ? ` · ${p.category}` : ""}
                            </Txt>
                            {p.stock <= 0 ? <Badge text={t("out")} tone="bad" /> : p.stock < p.min ? <Badge text={t("belowMin")} tone="warn" /> : null}
                          </View>
                        </View>
                        <View style={{ alignItems: "flex-end" }}>
                          <Txt weight="700" color={tone}>
                            {qty(p.stock)} {p.unit}
                          </Txt>
                          <Txt muted size={13}>
                            {money(p.price)}
                          </Txt>
                        </View>
                      </Pressable>
                    );
                  })}
                </List>
                {rows.length > limit && <Btn title={`+ ${Math.min(PAGE, rows.length - limit)}`} kind="secondary" onPress={() => setLimit((l) => l + PAGE)} />}
                <Card>
                  <Lines items={[showCost && [t("stockSum"), money(totalCost), "bold"], [t("retailSum"), money(totalRetail)]]} />
                </Card>
              </>
            )}
          </>
        )
      )}

      <ProductSheet
        product={open}
        canManage={canManage}
        onClose={() => setOpen(null)}
        onEdit={(p) => {
          setOpen(null);
          router.push({ pathname: "/store/product", params: { id: p.id } });
        }}
      />
      <Scanner
        open={scanner}
        onClose={() => setScanner(false)}
        onScan={(code) => {
          const p = list.find((x) => x.barcode === code || x.sku === code);
          if (!p) return { ok: false, text: t("unknownCode", { q: code }) };
          setScanner(false);
          setOpen(p);
          return { ok: true, text: p.name };
        }}
      />
    </Screen>
  );
}

/** Карточка товара: цены, коды, остаток. Как боковая панель товара на сайте. */
function ProductSheet({ product: p, canManage, onClose, onEdit }: { product: StockProduct | null; canManage: boolean; onClose: () => void; onEdit: (p: StockProduct) => void }) {
  const t = useStockMsg(),
    c = useColors();
  return (
    <Sheet open={!!p} onClose={onClose} title={p?.name} footer={p && canManage ? <Btn title={t("edit")} icon="create-outline" onPress={() => onEdit(p)} /> : undefined}>
      {p && (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {[
              [t("price"), money(p.price)],
              ...(p.cost !== null ? [[t("cost"), money(p.cost)] as const, [t("markup"), markup(p)] as const] : []),
            ].map(([k, v]) => (
              <View key={k} style={{ flex: 1, padding: 12, borderRadius: radius.m, backgroundColor: c.surface, gap: 2 }}>
                <Txt muted size={13} numberOfLines={1} adjustsFontSizeToFit>
                  {k}
                </Txt>
                <Txt weight="700" size={17} numberOfLines={1} adjustsFontSizeToFit>
                  {v}
                </Txt>
              </View>
            ))}
          </View>
          <Card>
            <Lines
              items={[
                [t("stock"), `${qty(p.stock)} ${p.unit}`, "bold"],
                p.min > 0 && [t("min"), `${qty(p.min)} ${p.unit}`],
                [t("sku"), p.sku],
                [t("barcode"), p.barcode || "—"],
                !!p.ntin && [t("ntin"), p.ntin],
                [t("category"), p.category],
                [t("unit"), p.unit],
              ]}
            />
          </Card>
          {p.stock <= 0 ? <Notice tone="bad" icon="alert-circle">{t("out")}</Notice> : p.stock < p.min ? <Notice tone="warn" icon="alert-circle">{t("low")}</Notice> : null}
        </>
      )}
    </Sheet>
  );
}
