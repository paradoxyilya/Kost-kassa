import { Stack } from "expo-router";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { SessionProvider, useSession } from "../src/session";
import { PrefsProvider } from "../src/prefs";
import { OutboxProvider } from "../src/outbox";
import { useMsg } from "../src/messages";
import { Btn, Busy, Empty, Screen, useColors, useIsDark } from "../src/ui";

function Routes() {
  const s = useSession();
  const m = useMsg();
  const c = useColors();
  const dark = useIsDark();
  if (s.loading)
    return (
      <Screen>
        <Busy />
      </Screen>
    );
  // Нет сети при запуске: вход сохранён — предлагаем повторить, а не вводить пароль заново.
  if (s.offline && !s.me)
    return (
      <Screen>
        <Empty icon="cloud-offline-outline" title={m("common.offline")} text={s.server} action={<Btn title={m("login.retry")} icon="refresh" onPress={s.retry} style={{ marginTop: 12, alignSelf: "stretch" }} />} />
      </Screen>
    );
  return (
    <>
      <StatusBar style={dark ? "light" : "dark"} />
      <Stack
        key={`${s.me?.user.id}:${s.me?.organization?.id}`}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.bg },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Protected guard={!s.me}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Protected guard={!!s.me}>
          <Stack.Screen name="organizations" />
          <Stack.Protected guard={s.organizationChosen}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings/personal" />
            <Stack.Screen name="settings/security" />
            <Stack.Screen name="settings/app" />
            <Stack.Screen name="settings/company" />
            <Stack.Screen name="settings/branches" />
            <Stack.Screen name="settings/staff" />
            <Stack.Screen name="settings/roles" />
            <Stack.Screen name="assistant" />
            <Stack.Screen name="store/product" />
            <Stack.Screen name="store/docs" />
            <Stack.Screen name="store/editor" />
            <Stack.Screen name="store/inventory" />
          </Stack.Protected>
        </Stack.Protected>
      </Stack>
    </>
  );
}
export default function Root() {
  return (
    <SafeAreaProvider>
      <PrefsProvider>
        <SessionProvider>
          <OutboxProvider>
            <Routes />
          </OutboxProvider>
        </SessionProvider>
      </PrefsProvider>
    </SafeAreaProvider>
  );
}
