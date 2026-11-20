import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { Ionicons, useColors, type IconName } from "../../src/ui";

const icon =
  (on: IconName, off: IconName) =>
  ({ focused, color, size }: { focused: boolean; color: ColorValue; size: number }) => <Ionicons name={focused ? on : off} size={size} color={typeof color === "string" ? color : undefined} />;

export default function Layout() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.accentInk,
        tabBarInactiveTintColor: c.ink3,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.line },
        tabBarLabelStyle: { fontSize: 12, fontWeight: "600" },
        sceneStyle: { backgroundColor: c.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: m("tab.pos"),
          tabBarIcon: icon("calculator", "calculator-outline"),
          href: s.can("pos.sale.create") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="sales"
        options={{
          title: m("tab.sales"),
          tabBarIcon: icon("receipt", "receipt-outline"),
          href: s.can("pos.sale.create") || s.can("pos.sale.view_all") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="stock"
        options={{
          title: m("tab.inventory"),
          tabBarIcon: icon("cube", "cube-outline"),
          href: s.can("catalog.product.view") || s.can("stock.inventory.manage") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="dashboard"
        options={{
          title: m("tab.overview"),
          tabBarIcon: icon("stats-chart", "stats-chart-outline"),
          href: s.can("reports.sales.view") ? undefined : null,
        }}
      />
      <Tabs.Screen name="profile" options={{ title: m("tab.profile"), tabBarIcon: icon("person-circle", "person-circle-outline") }} />
    </Tabs>
  );
}
