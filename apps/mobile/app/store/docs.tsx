/**
 * Журнал складских документов одного типа (?type=RECEIPT|WRITE_OFF|INVENTORY|TRANSFER) и просмотр документа.
 * Кнопка внизу создаёт новый: ревизия — экран со сканером, остальные — /store/editor.
 */
import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { type DocDetail, type DocRow, type DocType, useStockMsg, useWhen } from "../../src/stock";
import { Btn, Busy, Card, Empty, ErrorText, IconBtn, Lines, List, Row, Screen, Sheet, Txt, money, qty, useColors } from "../../src/ui";

const TYPES: DocType[] = ["RECEIPT", "WRITE_OFF", "INVENTORY", "TRANSFER"];
const PAGE = 20;

export default function Docs() {
  const params = useLocalSearchParams<{ type?: string }>();
  const type: DocType = TYPES.includes(params.type as DocType) ? (params.type as DocType) : "RECEIPT";
  const s = useSession(),
    t = useStockMsg(),
    when = useWhen(),
    m = useMsg(),
    c = useColors();
  const [page, setPage] = useState(1),
    [openId, setOpenId] = useState<string | null>(null);
  const canView = s.can("stock.balance.view");
  const canCreate = s.can(type === "INVENTORY" ? "stock.inventory.manage" : "stock.document.manage");
  const list = useResource<{ total: number; items: DocRow[] }>(`/stock/documents?type=${type}&page=${page}&limit=${PAGE}`, canView);
  const d = list.data;
  const create = () => router.push(type === "INVENTORY" ? "/store/inventory" : { pathname: "/store/editor", params: { type } });
  const icon = type === "RECEIPT" ? "arrow-down-circle-outline" : type === "WRITE_OFF" ? "remove-circle-outline" : type === "INVENTORY" ? "clipboard-outline" : "swap-horizontal-outline";
  const detail = (r: DocRow) => (type === "RECEIPT" ? r.supplier : type === "WRITE_OFF" ? r.reason : r.comment);
  return (
    <Screen
      title={t(`${type}.title`)}
      subtitle={t(`${type}.hint`)}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      right={<IconBtn icon="refresh" label={m("common.refresh")} onPress={() => void list.reload()} />}
      footer={canCreate ? <Btn title={t(`${type}.create`)} icon="add" onPress={create} /> : undefined}
    >
      {!canView && <Empty icon="lock-closed-outline" title={t("noRight")} />}
      <ErrorText error={list.error} />
      {list.loading && !d && <Busy />}
      {d && d.items.length === 0 && <Empty icon={icon} title={t("noDocs")} text={t("noDocsText")} />}
      {!!d?.items.length && (
        <List>
          {d.items.map((r) => (
            <Row
              key={r.id}
              icon={icon}
              iconTone={type === "WRITE_OFF" ? "warn" : "accent"}
              title={`№ ${r.number} · ${when(r.postedAt)}`}
              subtitle={[detail(r), r.warehouse, t("positions", { n: r.positions })].filter(Boolean).join(" · ")}
              value={r.totalCost == null ? undefined : (type === "INVENTORY" && r.totalCost > 0 ? "+" : "") + money(r.totalCost)}
              valueColor={type === "INVENTORY" && (r.totalCost ?? 0) < 0 ? c.bad : undefined}
              onPress={() => setOpenId(r.id)}
            />
          ))}
        </List>
      )}
      {d && d.total > PAGE && (
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Btn title="←" kind="secondary" disabled={page === 1} onPress={() => setPage((p) => p - 1)} style={{ flex: 1 }} />
          <Txt muted>
            {page} / {Math.ceil(d.total / PAGE)}
          </Txt>
          <Btn title="→" kind="secondary" disabled={page * PAGE >= d.total} onPress={() => setPage((p) => p + 1)} style={{ flex: 1 }} />
        </View>
      )}
      <DocSheet id={openId} onClose={() => setOpenId(null)} />
    </Screen>
  );
}

function DocSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useStockMsg(),
    when = useWhen(),
    c = useColors();
  const doc = useResource<DocDetail>(`/stock/documents/${id}`, !!id);
  const d = doc.data;
  return (
    <Sheet open={!!id} onClose={onClose} title={d ? `${t(`${d.type}.one`)} № ${d.number}` : undefined}>
      <ErrorText error={doc.error} />
      {!d ? (
        <Busy />
      ) : (
        <>
          <Txt muted size={14}>
            {[when(d.postedAt), d.warehouse.name, d.author && `${t("author")}: ${d.author}`].filter(Boolean).join(" · ")}
          </Txt>
          {(d.supplier || d.reason || d.comment) && (
            <Card>
              <Lines items={[!!d.supplier && [t("supplier"), d.supplier], !!d.reason && [t("reason"), d.reason], !!d.comment && [t("comment"), d.comment]]} />
            </Card>
          )}
          <List>
            {d.items.map((i) => (
              <View key={i.variantId} style={{ padding: 14, gap: 4 }}>
                <Txt weight="600">{i.name}</Txt>
                {d.type === "INVENTORY" ? (
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                    <Txt muted size={14}>
                      {t("was")} {qty(i.expectedQty ?? 0)} → {t("counted")} {qty(i.countedQty ?? 0)}
                    </Txt>
                    <Txt weight="700" color={i.quantity < 0 ? c.bad : i.quantity > 0 ? c.ok : c.ink3}>
                      {i.quantity > 0 ? "+" : ""}
                      {qty(i.quantity)} {i.unit}
                    </Txt>
                  </View>
                ) : (
                  <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                    <Txt muted size={14}>
                      {qty(i.quantity)} {i.unit}
                      {i.unitCost != null ? ` × ${money(i.unitCost)}` : ""}
                    </Txt>
                    {i.unitCost != null && <Txt weight="700">{money(Math.round(i.unitCost * i.quantity))}</Txt>}
                  </View>
                )}
              </View>
            ))}
          </List>
          {d.totalCost != null && (
            <Card>
              <Lines items={[[d.type === "INVENTORY" ? (d.totalCost < 0 ? t("shortage") : d.totalCost > 0 ? t("surplus") : t("noDiff")) : t("total"), money(Math.abs(d.totalCost)), "bold"]]} />
            </Card>
          )}
        </>
      )}
    </Sheet>
  );
}
