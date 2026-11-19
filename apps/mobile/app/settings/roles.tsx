/**
 * Роли и права: список ролей → редактор с правами по группам (переключатели, «Все / Ничего» на группу).
 * Роль владельца не меняется; у стандартных ролей меняются права, но не название; свою роль можно удалить,
 * если она никому не назначена.
 */
import { useState } from "react";
import { Pressable, Switch, View } from "react-native";
import { router } from "expo-router";
import { PERMISSION_GROUPS, roleSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { usePermName, useRoleName } from "../../src/permissions";
import { ApiError } from "../../src/core/api-client";
import { ConfirmSheet, type Confirm } from "../../src/confirm";
import { Badge, Btn, Busy, Card, Empty, ErrorText, Field, FieldError, IconBtn, List, Notice, Row, Screen, SectionLabel, Txt, useColors } from "../../src/ui";

interface Role {
  id: string;
  name: string;
  isSystem: boolean;
  isOwnerRole: boolean;
  permissions: string[];
  members: number;
}
const ALL_CODES: string[] = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.code));

export default function Roles() {
  const s = useSession(),
    m = useMsg();
  const canView = s.can("staff.view"),
    canManage = s.can("staff.role.manage");
  const roles = useResource<Role[]>("/roles", canView);
  const roleName = useRoleName();
  const [open, setOpen] = useState<Role | "new" | null>(null),
    [notice, setNotice] = useState("");
  const back = <IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />;

  if (!canView)
    return (
      <Screen title={m("ro.title")} left={back}>
        <Empty icon="lock-closed-outline" title={m("st.noRight")} />
      </Screen>
    );
  if (open)
    return (
      <RoleEditor
        role={open === "new" ? null : open}
        canManage={canManage}
        onBack={() => setOpen(null)}
        onDone={(text) => {
          setOpen(null);
          setNotice(text);
          void roles.reload();
        }}
      />
    );
  return (
    <Screen title={m("ro.title")} left={back} footer={canManage ? <Btn title={m("ro.new")} icon="add" onPress={() => { setNotice(""); setOpen("new"); }} /> : undefined}>
      {!canManage && <Notice tone="warn" icon="lock-closed-outline">{m("ro.readOnly")}</Notice>}
      {!!notice && <Notice tone="ok" icon="checkmark-circle">{notice}</Notice>}
      <ErrorText error={roles.error} />
      {roles.loading && !roles.data && <Busy />}
      {!!roles.data?.length && (
        <List>
          {roles.data.map((r) => (
            <Row
              key={r.id}
              icon={r.isOwnerRole ? "star-outline" : "shield-outline"}
              iconTone={r.isOwnerRole ? "warn" : "accent"}
              title={roleName(r.name)}
              subtitle={`${m("ro.members", { n: r.members })} · ${m("ro.perms", { n: r.isOwnerRole ? ALL_CODES.length : r.permissions.length })}`}
              right={r.isSystem ? <Badge text={m("ro.system")} /> : undefined}
              onPress={() => setOpen(r)}
            />
          ))}
        </List>
      )}
    </Screen>
  );
}

function RoleEditor({ role, canManage, onBack, onDone }: { role: Role | null; canManage: boolean; onBack: () => void; onDone: (text: string) => void }) {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const perm = usePermName();
  const roleName = useRoleName();
  const isNew = !role;
  const locked = !canManage || !!role?.isOwnerRole;
  const [name, setName] = useState(role?.name ?? ""),
    [perms, setPerms] = useState<string[]>(role?.isOwnerRole ? ALL_CODES : (role?.permissions ?? [])),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<Confirm | null>(null);
  const has = (code: string) => perms.includes(code);
  const toggle = (code: string, on: boolean) => setPerms((p) => (on ? [...new Set([...p, code])] : p.filter((x) => x !== code)));
  const setGroup = (codes: string[], on: boolean) => setPerms((p) => (on ? [...new Set([...p, ...codes])] : p.filter((x) => !codes.includes(x))));
  const changed = isNew || name !== role!.name || [...perms].sort().join() !== [...role!.permissions].sort().join();

  const save = async () => {
    setFields({});
    setError(null);
    const p = roleSchema.safeParse({ name: role?.isSystem ? role.name : name, permissions: perms });
    if (!p.success) return setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      if (isNew) await s.client.request("/roles", { body: p.data });
      else await s.client.request(`/roles/${role!.id}`, { method: "PATCH", body: p.data });
      // Права своей роли меняют то, что видно в приложении, — перечитываем профиль.
      if (role && role.id === s.me?.membership?.role?.id) await s.reload();
      onDone(isNew ? m("ro.created") : m("ro.saved"));
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title={isNew ? m("ro.new") : roleName(role!.name)}
      subtitle={role ? m("ro.members", { n: role.members }) : undefined}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={onBack} />}
      footer={!locked && changed ? <Btn title={m("set.save")} big busy={busy} disabled={!role?.isSystem && !name.trim()} onPress={() => void save()} /> : undefined}
    >
      {role?.isOwnerRole && <Notice tone="warn" icon="star-outline">{m("ro.ownerLocked")}</Notice>}
      {!canManage && !role?.isOwnerRole && <Notice tone="warn" icon="lock-closed-outline">{m("ro.readOnly")}</Notice>}
      <ErrorText error={error} />
      {!role?.isSystem ? (
        <Card>
          <Field label={m("ro.name")} icon="shield-outline" placeholder={m("ro.namePh")} value={name} onChangeText={setName} editable={!locked} maxLength={120} autoFocus={isNew} />
          <FieldError text={fields.name} />
        </Card>
      ) : (
        !role.isOwnerRole && (
          <Txt faint size={13}>
            {m("ro.systemName")}
          </Txt>
        )
      )}
      <FieldError text={fields.permissions} />

      {PERMISSION_GROUPS.map((g) => {
        const codes = g.permissions.map((p) => p.code as string);
        const on = codes.filter(has).length;
        return (
          <View key={g.key} style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <SectionLabel>{`${perm(`g.${g.key}`)} · ${on}/${codes.length}`}</SectionLabel>
              </View>
              {!locked && (
                <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setGroup(codes, on < codes.length)}>
                  <Txt color={c.accentInk} weight="700" size={14}>
                    {on < codes.length ? m("ro.all") : m("ro.none")}
                  </Txt>
                </Pressable>
              )}
            </View>
            <Card style={{ paddingVertical: 4, gap: 0 }}>
              {codes.map((code, i) => (
                <View key={code} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}>
                  <Txt style={{ flex: 1 }}>{perm(code)}</Txt>
                  <Switch accessibilityLabel={perm(code)} disabled={locked} value={has(code)} onValueChange={(v) => toggle(code, v)} trackColor={{ true: c.accent, false: c.lineStrong }} thumbColor="#ffffff" />
                </View>
              ))}
            </Card>
          </View>
        );
      })}

      {canManage && role && !role.isSystem && (
        <Btn
          title={m("ro.delete")}
          kind="danger"
          icon="trash-outline"
          style={{ marginTop: 8 }}
          onPress={() => {
            if (role.members > 0) return setError(new Error(m("ro.inUse", { n: role.members })));
            setConfirm({
              text: m("ro.deleteConfirm", { n: role.name }),
              action: m("br.confirm"),
              run: async () => {
                await s.client.request(`/roles/${role.id}`, { method: "DELETE" });
                onDone(m("ro.deleted"));
              },
            });
          }}
        />
      )}
      <ConfirmSheet confirm={confirm} onClose={() => setConfirm(null)} onError={setError} />
    </Screen>
  );
}
