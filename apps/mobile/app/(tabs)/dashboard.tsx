import { useState } from "react";
import { View } from "react-native";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { Busy, Card, Chips, Empty, ErrorText, IconBtn, List, Row, Screen, SectionLabel, Stat, Txt, money, qty, useColors } from "../../src/ui";

interface Dashboard {
  kpis: { revenue: { value: number; delta?: number | null }; receipts: { value: number; delta?: number | null }; avg: { value: number; delta?: number | null } };
  series: { label: string; current: number | null }[];
  top: { name: string; qty: number; revenue: number }[];
}
type Period = "today" | "week" | "month";

/** Подпись оси: «1,2 млн», «350 тыс». */
const UNITS = { ru: ["млн", "тыс"], kk: ["млн", "мың"], en: ["M", "k"] } as const;
const short = (tiyn: number, locale: keyof typeof UNITS) => {
  const v = tiyn / 100;
  const [mln, th] = UNITS[locale];
  if (Math.abs(v) >= 1e6) return `${(v / 1e6).toLocaleString("ru-RU", { maximumFractionDigits: 1 })} ${mln}`;
  if (Math.abs(v) >= 1e3) return `${Math.round(v / 1e3)} ${th}`;
  return String(Math.round(v));
};

export default function Overview() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const [period, setPeriod] = useState<Period>("today");
  const can = s.can("reports.sales.view");
  const report = useResource<Dashboard>(`/reports/dashboard?period=${period}`, can);
  if (!can)
    return (
      <Screen title={m("ov.title")}>
        <Empty icon="lock-closed-outline" title={m("ov.noRight")} />
      </Screen>
    );
  const data = report.data;
  const series = data?.series ?? [];
  const max = Math.max(1, ...series.map((p) => Math.abs(p.current ?? 0)));
  // На телефоне подписей не больше ~8, иначе они слипаются.
  const every = Math.max(1, Math.ceil(series.length / 8));
  return (
    <Screen title={m("ov.title")} subtitle={s.me?.organization?.name} right={<IconBtn icon="refresh" label={m("common.refresh")} onPress={() => void report.reload()} />}>
      <Chips
        value={period}
        onChange={setPeriod}
        items={[
          { value: "today", label: m("ov.today") },
          { value: "week", label: m("ov.week") },
          { value: "month", label: m("ov.month") },
        ]}
      />
      <ErrorText error={report.error} />
      {report.loading && !data && <Busy />}
      {data && (
        <>
          <Card tone="accent">
            <Txt muted>{s.t("report.revenue")}</Txt>
            <Txt size={36} weight="800" style={{ letterSpacing: -1 }} adjustsFontSizeToFit numberOfLines={1}>
              {money(data.kpis.revenue.value)}
            </Txt>
          </Card>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat label={s.t("report.receipts")} value={String(data.kpis.receipts.value)} />
            <Stat label={m("ov.avg")} value={money(data.kpis.avg.value)} />
          </View>
          {series.length > 1 && (
            <>
              <SectionLabel>{m("ov.chart")}</SectionLabel>
              <Card>
                <Txt faint size={12}>
                  {short(max, s.locale)} ₸
                </Txt>
                <View style={{ flexDirection: "row", alignItems: "flex-end", height: 140, gap: series.length > 20 ? 2 : 6 }} accessibilityLabel={m("ov.chart")}>
                  {series.map((p, i) => {
                    const v = p.current ?? 0;
                    return (
                      <View key={i} style={{ flex: 1, height: "100%", justifyContent: "flex-end" }} accessibilityLabel={`${p.label}: ${money(v)}`}>
                        <View style={{ height: `${Math.max(v ? 3 : 0, (Math.abs(v) / max) * 100)}%`, backgroundColor: v < 0 ? c.bad : c.accent, borderTopLeftRadius: 4, borderTopRightRadius: 4 }} />
                      </View>
                    );
                  })}
                </View>
                <View style={{ flexDirection: "row", gap: series.length > 20 ? 2 : 6 }}>
                  {series.map((p, i) => (
                    <Txt key={i} faint size={11} center numberOfLines={1} style={{ flex: 1 }}>
                      {i % every === 0 ? p.label : ""}
                    </Txt>
                  ))}
                </View>
              </Card>
            </>
          )}
          <SectionLabel>{m("ov.top")}</SectionLabel>
          {!data.top.length ? (
            <Empty icon="bar-chart-outline" title={m("ov.noSales")} />
          ) : (
            <List>
              {data.top.map((p, i) => (
                <Row key={i} icon={i < 3 ? "trophy-outline" : "cube-outline"} iconTone={i < 3 ? "warn" : "plain"} title={p.name} subtitle={s.t("pos.pcs", { n: qty(p.qty) })} value={money(p.revenue)} />
              ))}
            </List>
          )}
        </>
      )}
    </Screen>
  );
}
