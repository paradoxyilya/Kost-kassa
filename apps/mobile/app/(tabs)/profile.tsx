import { useCallback, useState } from "react";
import { Linking, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Constants from "expo-constants";
import { LOCALES } from "@kassa/i18n";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { usePrefs } from "../../src/prefs";
import { useResource } from "../../src/hooks";
import { Badge, Btn, Card, ErrorText, List, Row, Screen, Txt, useColors } from "../../src/ui";

/** Две буквы для аватара: «Айгерим Сапарова» → «АС», почта → первая буква. */
function initials(name: string) {
  return name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export default function Profile() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const { prefs } = usePrefs();
  const [error, setError] = useState<unknown>(null);
  // Есть ли ответ поддержки, который пользователь ещё не прочитал.
  const help = useResource<{ support: { unread: number } | null }>("/assistant/status");
  useFocusEffect(
    useCallback(() => {
      void help.reload();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );
  const u = s.me?.user;
  const name = u?.fullName || u?.email || "";
  const role = s.me?.membership?.isOwner ? null : s.me?.membership?.position || s.me?.membership?.role?.name;
  const themeLabel = prefs.theme === "dark" ? m("set.themeDark") : prefs.theme === "light" ? m("set.themeLight") : m("set.themeSystem");
  const lang = LOCALES.find((l) => l.value === s.locale)?.label ?? "";
  return (
    <Screen title={m("tab.profile")}>
      <Card onPress={() => router.push("/settings/personal")}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
            <Txt color={c.onAccent} weight="800" size={20}>
              {initials(name)}
            </Txt>
          </View>
          <View style={{ flex: 1 }}>
            <Txt weight="700" size={18} numberOfLines={1}>
              {name}
            </Txt>
            <Txt muted size={14} numberOfLines={1}>
              {[u?.phone, u?.email].filter(Boolean).join(" · ")}
            </Txt>
            {!!role && (
              <Txt faint size={13} numberOfLines={1}>
                {role}
              </Txt>
            )}
          </View>
        </View>
      </Card>

      <List>
        <Row icon="person-outline" iconTone="accent" title={m("set.personal")} subtitle={m("set.personalHint")} onPress={() => router.push("/settings/personal")} />
        <Row
          icon="shield-checkmark-outline"
          iconTone={u?.twoFactorEnabled ? "accent" : "warn"}
          title={m("set.security")}
          subtitle={`${u?.hasPassword === false ? m("set.setPassword") : m("set.password")} · ${m("set.tfa")}: ${u?.twoFactorEnabled ? m("set.tfaOn") : m("set.tfaOff")}`}
          onPress={() => router.push("/settings/security")}
        />
        <Row icon="options-outline" title={m("set.app")} subtitle={`${lang} · ${themeLabel}`} onPress={() => router.push("/settings/app")} />
      </List>

      <List>
        <Row
          icon={help.data?.support ? "headset-outline" : "chatbubbles-outline"}
          iconTone="accent"
          title={help.data?.support ? m("as.supportTitle") : m("as.title")}
          subtitle={help.data?.support?.unread ? m("as.newReply") : m("as.rowHint")}
          right={help.data?.support?.unread ? <Badge text={String(help.data.support.unread)} tone="bad" /> : undefined}
          onPress={() => router.push("/assistant")}
        />
      </List>

      <List>
        <Row icon="storefront-outline" iconTone="accent" title={s.me?.organization?.name ?? m("co.title")} subtitle={m("co.hint")} onPress={() => router.push("/settings/company")} />
        {s.can("settings.branch.manage") && <Row icon="git-branch-outline" title={m("br.title")} subtitle={m("br.hint")} onPress={() => router.push("/settings/branches")} />}
        {s.can("staff.view") && <Row icon="people-outline" title={m("st.title")} subtitle={m("st.hint")} onPress={() => router.push("/settings/staff")} />}
        {s.can("staff.view") && <Row icon="shield-checkmark-outline" title={m("ro.title")} subtitle={m("ro.hint")} onPress={() => router.push("/settings/roles")} />}
        {(s.me?.organizations.length ?? 0) > 1 && <Row icon="swap-horizontal" title={m("org.switch")} onPress={() => router.push("/organizations")} />}
        <Row icon="globe-outline" title={m("set.help")} subtitle={m("set.helpHint")} onPress={() => void Linking.openURL(`${s.server}/dashboard`)} />
        <Row icon="server-outline" title={s.server} subtitle={m("prof.server")} />
      </List>

      <ErrorText error={error} />
      <Btn title={m("prof.signOut")} kind="danger" icon="log-out-outline" onPress={() => void s.logout().catch(setError)} style={{ marginTop: 4 }} />
      <Txt faint center size={13}>
        {m("prof.version", { v: Constants.expoConfig?.version ?? "1.0.0" })}
      </Txt>
    </Screen>
  );
}
