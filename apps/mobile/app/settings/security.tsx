import { useState } from "react";
import { Linking, Share, View } from "react-native";
import { router } from "expo-router";
import { passwordSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { ApiError } from "../../src/core/api-client";
import { Badge, Btn, Card, ErrorText, Field, FieldError, IconBtn, Notice, Screen, SectionLabel, Txt, useColors } from "../../src/ui";

/** Безопасность: пароль, двухфакторная защита, выход на других устройствах. */
export default function Security() {
  const s = useSession(),
    m = useMsg();
  return (
    <Screen title={m("set.security")} left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}>
      <PasswordCard />
      <TwoFactorCard />
      <DevicesCard />
    </Screen>
  );
}

function PasswordCard() {
  const s = useSession(),
    m = useMsg();
  const has = s.me?.user.hasPassword !== false;
  const [open, setOpen] = useState(!has),
    [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [repeat, setRepeat] = useState(""),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [done, setDone] = useState(""),
    [busy, setBusy] = useState(false);
  const submit = async () => {
    setFields({});
    setError(null);
    const p = passwordSchema.safeParse(next);
    if (!p.success) return setFields({ password: p.error.issues[0]!.message });
    if (next !== repeat) return setFields({ repeat: m("set.mismatch") });
    if (has && !current) return setFields({ currentPassword: m("set.enterCurrent") });
    setBusy(true);
    try {
      await s.client.request("/auth/set-password", { body: { password: next, ...(has ? { currentPassword: current } : {}) } });
      setDone(has ? m("set.pwDone") : m("set.pwSet"));
      setCurrent("");
      setNext("");
      setRepeat("");
      setOpen(false);
      await s.reload();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SectionLabel>{m("set.password")}</SectionLabel>
      <Card>
        {!!done && <Notice tone="ok" icon="checkmark-circle">{done}</Notice>}
        {!has && <Notice tone="warn" icon="key-outline">{m("set.noPassword")}</Notice>}
        {open ? (
          <>
            {has && (
              <>
                <Field label={m("set.current")} icon="lock-closed-outline" secureTextEntry autoComplete="current-password" textContentType="password" value={current} onChangeText={setCurrent} />
                <FieldError text={fields.currentPassword} />
              </>
            )}
            <Field label={m("set.new")} icon="key-outline" secureTextEntry autoComplete="new-password" textContentType="newPassword" value={next} onChangeText={setNext} />
            <FieldError text={fields.password} />
            <Field label={m("set.repeat")} icon="key-outline" secureTextEntry autoComplete="new-password" textContentType="newPassword" value={repeat} onChangeText={setRepeat} />
            <FieldError text={fields.repeat} />
            <Txt muted size={14}>
              {m("set.pwHint")}
            </Txt>
            <ErrorText error={error} />
            <Btn title={has ? m("set.changePassword") : m("set.setPassword")} busy={busy} disabled={!next || !repeat} onPress={() => void submit()} />
            {has && <Btn title={s.t("common.cancel")} kind="ghost" onPress={() => setOpen(false)} />}
          </>
        ) : (
          <Btn title={has ? m("set.changePassword") : m("set.setPassword")} kind="secondary" icon="key-outline" onPress={() => { setDone(""); setOpen(true); }} />
        )}
      </Card>
    </>
  );
}

function TwoFactorCard() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const on = !!s.me?.user.twoFactorEnabled;
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null),
    [disabling, setDisabling] = useState(false),
    [code, setCode] = useState(""),
    [error, setError] = useState<unknown>(null),
    [done, setDone] = useState(""),
    [busy, setBusy] = useState(false);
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
  // Ключ показываем группами по 4 — так его проще перепечатать.
  const grouped = setup?.secret.replace(/(.{4})/g, "$1 ").trim();
  return (
    <>
      <SectionLabel>2FA</SectionLabel>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Txt weight="700">{m("set.tfa")}</Txt>
          <Badge tone={on ? "ok" : "plain"} text={on ? m("set.tfaOn") : m("set.tfaOff")} />
        </View>
        <Txt muted size={14}>
          {m("set.tfaText")}
        </Txt>
        {!!done && <Notice tone="ok" icon="checkmark-circle">{done}</Notice>}
        <ErrorText error={error} />
        {!on && !setup && (
          <Btn
            title={m("set.tfaStart")}
            icon="shield-checkmark-outline"
            busy={busy}
            onPress={() =>
              void run(async () => {
                setDone("");
                setSetup(await s.client.request<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", { method: "POST" }));
              })
            }
          />
        )}
        {!on && setup && (
          <>
            <Txt weight="600">{m("set.tfaStep1")}</Txt>
            <Btn title={m("set.tfaOpen")} kind="secondary" icon="open-outline" onPress={() => void Linking.openURL(setup.otpauthUrl).catch(setError)} />
            <Txt muted size={14}>
              {m("set.tfaKey")}
            </Txt>
            <View style={{ padding: 12, borderRadius: 12, backgroundColor: c.sunken }}>
              <Txt selectable weight="700" size={17} center style={{ letterSpacing: 1 }}>
                {grouped}
              </Txt>
            </View>
            <Btn title={m("set.tfaShareKey")} kind="ghost" icon="copy-outline" onPress={() => void Share.share({ message: setup.secret })} />
            <Txt weight="600">{m("set.tfaStep2")}</Txt>
            <Field label={m("set.code")} icon="keypad-outline" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ""))} />
            <Btn
              title={m("set.tfaEnable")}
              busy={busy}
              disabled={code.length !== 6}
              onPress={() =>
                void run(async () => {
                  await s.client.request("/auth/2fa/enable", { body: { code } });
                  setSetup(null);
                  setCode("");
                  setDone(m("set.tfaEnabled"));
                  await s.reload();
                })
              }
            />
            <Btn title={s.t("common.cancel")} kind="ghost" onPress={() => { setSetup(null); setCode(""); }} />
          </>
        )}
        {on &&
          (disabling ? (
            <>
              <Txt muted size={14}>
                {m("set.tfaDisableText")}
              </Txt>
              <Field label={m("set.code")} icon="keypad-outline" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ""))} />
              <Btn
                title={m("set.tfaDisable")}
                kind="danger"
                busy={busy}
                disabled={code.length !== 6}
                onPress={() =>
                  void run(async () => {
                    await s.client.request("/auth/2fa/disable", { body: { code } });
                    setDisabling(false);
                    setCode("");
                    setDone(m("set.tfaDisabled"));
                    await s.reload();
                  })
                }
              />
              <Btn title={s.t("common.cancel")} kind="ghost" onPress={() => { setDisabling(false); setCode(""); }} />
            </>
          ) : (
            <Btn title={m("set.tfaDisable")} kind="secondary" onPress={() => { setDone(""); setDisabling(true); }} />
          ))}
      </Card>
    </>
  );
}

function DevicesCard() {
  const s = useSession(),
    m = useMsg();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [done, setDone] = useState<number | null>(null);
  return (
    <>
      <SectionLabel>{m("set.devices")}</SectionLabel>
      <Card>
        <Txt muted size={14}>
          {m("set.logoutOthersText")}
        </Txt>
        {done !== null && <Notice tone="ok" icon="checkmark-circle">{m("set.logoutOthersDone", { n: done })}</Notice>}
        <ErrorText error={error} />
        <Btn
          title={m("set.logoutOthers")}
          kind="danger"
          icon="phone-portrait-outline"
          busy={busy}
          onPress={async () => {
            setBusy(true);
            setError(null);
            try {
              const r = await s.client.request<{ revoked: number }>("/auth/logout-others", { method: "POST" });
              setDone(r.revoked);
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        />
      </Card>
    </>
  );
}
