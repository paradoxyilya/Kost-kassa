import { useState } from "react";
import { router } from "expo-router";
import { updateProfileSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { ApiError } from "../../src/core/api-client";
import { Btn, Card, ErrorText, Field, FieldError, IconBtn, Notice, Screen, Txt } from "../../src/ui";
import type { Me } from "../../src/types";

/** Личные данные: имя и телефон. Почта — логин, её здесь не меняют. */
export default function Personal() {
  const s = useSession(),
    m = useMsg();
  const u = s.me!.user;
  const [name, setName] = useState(u.fullName ?? ""),
    [phone, setPhone] = useState(u.phone ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>(null),
    [fields, setFields] = useState<Record<string, string>>({}),
    [saved, setSaved] = useState(false);
  const changed = name.trim() !== (u.fullName ?? "") || phone.trim() !== (u.phone ?? "");
  const save = async () => {
    setBusy(true);
    setError(null);
    setFields({});
    setSaved(false);
    try {
      const p = updateProfileSchema.safeParse({ fullName: name, phone: phone.trim() ? phone : null });
      if (!p.success) {
        setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
        return;
      }
      const next = await s.client.request<Me>("/auth/me", { method: "PATCH", body: p.data });
      s.updateMe(next);
      // Сервер нормализует телефон (+77079004199) — показываем сохранённое, иначе форма считала бы себя изменённой.
      setName(next.user.fullName ?? "");
      setPhone(next.user.phone ?? "");
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen
      title={m("set.personal")}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      footer={<Btn title={m("set.save")} big busy={busy} disabled={!changed} onPress={() => void save()} />}
    >
      {saved && <Notice tone="ok" icon="checkmark-circle">{m("set.saved")}</Notice>}
      <ErrorText error={error} />
      <Card>
        <Field label={m("set.name")} icon="person-outline" value={name} onChangeText={setName} autoComplete="name" textContentType="name" maxLength={120} />
        <FieldError text={fields.fullName} />
        <Field label={m("set.phone")} icon="call-outline" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" placeholder="+7 7__ ___ __ __" />
        <FieldError text={fields.phone} />
      </Card>
      <Card>
        <Field label={m("set.email")} icon="mail-outline" value={u.email} editable={false} />
        <Txt muted size={14}>
          {m("set.emailHint")}
        </Txt>
      </Card>
    </Screen>
  );
}
