import { useState } from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import { LOCALES, type Locale } from "@kassa/i18n";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { usePrefs, type ThemePref } from "../../src/prefs";
import { Card, ErrorText, IconBtn, Screen, SectionLabel, Segments, Txt, useColors } from "../../src/ui";

/** Настройки приложения на этом телефоне: язык (сохраняется в профиле), тема, вибрация сканера. */
export default function AppSettings() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const { prefs, setPrefs } = usePrefs();
  const [error, setError] = useState<unknown>(null);
  return (
    <Screen title={m("set.app")} left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}>
      <SectionLabel>{m("set.language")}</SectionLabel>
      <Segments value={s.locale} items={LOCALES.map((l) => ({ value: l.value, label: l.label }))} onChange={(v) => void s.setLocale(v as Locale).catch(setError)} />
      <ErrorText error={error} />

      <SectionLabel>{m("set.theme")}</SectionLabel>
      <Segments<ThemePref>
        value={prefs.theme}
        onChange={(theme) => setPrefs({ theme })}
        items={[
          { value: "system", label: m("set.themeSystem"), icon: "phone-portrait-outline" },
          { value: "light", label: m("set.themeLight"), icon: "sunny-outline" },
          { value: "dark", label: m("set.themeDark"), icon: "moon-outline" },
        ]}
      />

      <SectionLabel>{m("set.scan")}</SectionLabel>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Txt weight="600">{m("set.vibrate")}</Txt>
            <Txt muted size={14}>
              {m("set.vibrateHint")}
            </Txt>
          </View>
          <Switch
            accessibilityLabel={m("set.vibrate")}
            value={prefs.scanVibrate}
            onValueChange={(scanVibrate) => setPrefs({ scanVibrate })}
            trackColor={{ true: c.accent, false: c.lineStrong }}
            thumbColor="#ffffff"
          />
        </View>
      </Card>
    </Screen>
  );
}
