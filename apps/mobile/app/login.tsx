import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { LOCALES, type Locale } from "@kassa/i18n";
import { useSession } from "../src/session";
import { useMsg } from "../src/messages";
import { Btn, Card, Chips, ErrorText, Field, Ionicons, Notice, Screen, Txt, useColors } from "../src/ui";
import { normalizeServer } from "../src/core/api-client";

export default function Login() {
  const s = useSession();
  const m = useMsg();
  const c = useColors();
  const [server, setServer] = useState(s.server),
    [editing, setEditing] = useState(!s.server),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [challenge, setChallenge] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setServer(s.server);
    setEditing(!s.server);
  }, [s.server]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      const url = normalizeServer(server);
      let response: Response;
      try {
        response = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(15000) });
      } catch {
        throw new Error(m("login.offline"));
      }
      if (!response.ok) throw new Error(m("login.serverAnswered", { n: response.status }));
      const data = await response.json().catch(() => ({}));
      if (data.status !== "ok") throw new Error(m("login.notKassa"));
      await s.configureServer(url);
      setEditing(false);
      setChallenge("");
    });

  return (
    <Screen>
      <View style={{ alignItems: "flex-end" }}>
        <Chips value={s.locale} items={LOCALES.map((l) => ({ value: l.value, label: l.short }))} onChange={(l) => void s.setLocale(l as Locale)} />
      </View>
      <View style={{ alignItems: "center", gap: 10, paddingVertical: 24 }}>
        <View style={{ width: 76, height: 76, borderRadius: 22, backgroundColor: c.accent, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="receipt" size={40} color={c.onAccent} />
        </View>
        <Txt size={32} weight="800" style={{ letterSpacing: -0.5 }}>
          Kassa
        </Txt>
        <Txt muted center>
          {m("login.tagline")}
        </Txt>
      </View>

      {editing ? (
        <Card>
          <Field
            label={m("login.server")}
            icon="server-outline"
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            value={server}
            onChangeText={setServer}
            onSubmitEditing={() => void connect()}
            placeholder="http://192.168.1.10:3000"
          />
          <Txt muted size={14}>
            {m("login.serverHint")}
          </Txt>
          <Btn title={m("login.check")} icon="link" busy={busy} disabled={!server.trim()} onPress={() => void connect()} />
        </Card>
      ) : (
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Ionicons name="checkmark-circle" size={22} color={c.ok} />
            <View style={{ flex: 1 }}>
              <Txt weight="600">{m("login.connected")}</Txt>
              <Txt muted size={14} numberOfLines={1}>
                {s.server}
              </Txt>
            </View>
            <Btn title={m("login.change")} kind="ghost" onPress={() => setEditing(true)} style={{ minHeight: 40, paddingHorizontal: 8 }} />
          </View>
        </Card>
      )}

      <ErrorText error={error} />

      {!editing &&
        (challenge ? (
          <Card>
            <Field label={m("login.code")} icon="keypad-outline" keyboardType="number-pad" autoComplete="one-time-code" value={code} onChangeText={setCode} maxLength={6} autoFocus />
            <Btn title={m("login.confirm")} busy={busy} disabled={code.length !== 6} onPress={() => void run(() => s.twoFactor(challenge, code))} />
            <Btn title={s.t("common.back")} kind="ghost" onPress={() => setChallenge("")} />
          </Card>
        ) : (
          <Card>
            <Field label={m("login.email")} icon="mail-outline" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="username" value={email} onChangeText={setEmail} />
            <Field label={m("login.password")} icon="lock-closed-outline" secureTextEntry autoComplete="current-password" textContentType="password" value={password} onChangeText={setPassword} />
            <Btn
              title={busy ? m("login.signingIn") : m("login.signIn")}
              big
              busy={busy}
              disabled={!email.trim() || !password}
              onPress={() =>
                void run(async () => {
                  const result = await s.login(email.trim(), password);
                  if (result.twoFactorRequired) setChallenge(result.challengeToken);
                  setPassword("");
                })
              }
            />
          </Card>
        ))}

      {!editing && <Btn title={m("login.register")} kind="ghost" onPress={() => void Linking.openURL(`${s.server}/register`)} />}
      {s.offline && <Notice tone="warn" icon="cloud-offline-outline">{m("login.offline")}</Notice>}
    </Screen>
  );
}
