/**
 * Сотрудники: список, приглашение по почте, роль, должность, доступ к филиалам, закрытие доступа и увольнение.
 * Владельца и себя менять нельзя — это же проверяет сервер.
 */
import { useState } from "react";
import { Switch, View } from "react-native";
import { router } from "expo-router";
import { inviteStaffSchema, updateStaffSchema } from "@kassa/shared";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { useRoleName } from "../../src/permissions";
import { ApiError } from "../../src/core/api-client";
import { ConfirmSheet, type Confirm } from "../../src/confirm";
import { Badge, Btn, Busy, Chips, Empty, ErrorText, Field, FieldError, IconBtn, List, MultiChips, Notice, Row, Screen, SectionLabel, Sheet, Txt, useColors } from "../../src/ui";

type Status = "ACTIVE" | "INVITED" | "SUSPENDED";
interface Member {
  id: string;
  status: Status;
  isOwner: boolean;
  position: string | null;
  allBranches: boolean;
  branchIds: string[];
  user: { id: string; email: string; phone: string | null; fullName: string; lastLoginAt: string | null };
  role: { id: string; name: string };
}
interface Role {
  id: string;
  name: string;
  isOwnerRole: boolean;
}
interface Branch {
  id: string;
  name: string;
}

const issuesToFields = (issues: { path: PropertyKey[]; message: string }[]) => Object.fromEntries(issues.map((i) => [String(i.path[0]), i.message]));

export default function Staff() {
  const s = useSession(),
    m = useMsg();
  const canView = s.can("staff.view"),
    canManage = s.can("staff.manage");
  const staff = useResource<Member[]>("/staff", canView);
  const roles = useResource<Role[]>("/roles", canView);
  const branches = useResource<Branch[]>("/branches", canView);
  const roleName = useRoleName();
  const [editing, setEditing] = useState<Member | null>(null),
    [inviting, setInviting] = useState(false),
    [confirm, setConfirm] = useState<Confirm | null>(null),
    [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null),
    [error, setError] = useState<unknown>(null);
  const assignable = (roles.data ?? []).filter((r) => !r.isOwnerRole);
  const reload = () => void staff.reload();
  const statusTone = (st: Status) => (st === "ACTIVE" ? "ok" : st === "INVITED" ? "accent" : "bad");

  if (!canView)
    return (
      <Screen title={m("st.title")} left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}>
        <Empty icon="lock-closed-outline" title={m("st.noRight")} />
      </Screen>
    );
  return (
    <Screen
      title={m("st.title")}
      subtitle={staff.data ? String(staff.data.length) : undefined}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      footer={canManage ? <Btn title={m("st.invite")} icon="person-add-outline" onPress={() => { setNotice(null); setInviting(true); }} /> : undefined}
    >
      {!canManage && <Notice tone="warn" icon="lock-closed-outline">{m("st.readOnly")}</Notice>}
      {notice && <Notice tone={notice.tone} icon={notice.tone === "ok" ? "checkmark-circle" : "alert-circle"}>{notice.text}</Notice>}
      <ErrorText error={error || staff.error || roles.error} />
      {staff.loading && !staff.data && <Busy />}
      {!!staff.data?.length && (
        <List>
          {staff.data.map((p) => {
            const me = p.id === s.me?.membership?.id;
            return (
              <Row
                key={p.id}
                icon={p.isOwner ? "star-outline" : "person-outline"}
                iconTone={p.isOwner ? "warn" : p.status === "SUSPENDED" ? "bad" : "accent"}
                title={`${p.user.fullName || p.user.email}${me ? ` (${m("st.you")})` : ""}`}
                subtitle={[...new Set([roleName(p.role.name), p.position, p.user.email].filter(Boolean))].join(" · ")}
                right={p.isOwner ? <Badge tone="warn" text={m("st.owner")} /> : <Badge tone={statusTone(p.status)} text={m(`st.s.${p.status}` as const)} />}
                onPress={canManage ? () => setEditing(p) : undefined}
              />
            );
          })}
        </List>
      )}
      <Txt faint size={13}>
        {m("st.limitHint")}
      </Txt>

      <InviteSheet
        open={inviting}
        roles={assignable}
        branches={branches.data ?? []}
        onClose={() => setInviting(false)}
        onDone={(email, mailed) => {
          setInviting(false);
          setNotice(mailed ? { tone: "ok", text: m("st.sent", { e: email }) } : { tone: "warn", text: m("st.notMailed") });
          reload();
        }}
      />
      <MemberSheet
        member={editing}
        roles={assignable}
        branches={branches.data ?? []}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setNotice({ tone: "ok", text: m("set.saved") });
          reload();
        }}
        onFire={(p) =>
          setConfirm({
            text: m("st.fireConfirm", { n: p.user.fullName || p.user.email }),
            action: m("st.fire"),
            run: async () => {
              await s.client.request(`/staff/${p.id}`, { method: "DELETE" });
              setEditing(null);
              setNotice({ tone: "ok", text: m("st.fired") });
              reload();
            },
          })
        }
      />
      <ConfirmSheet confirm={confirm} onClose={() => setConfirm(null)} onError={setError} />
    </Screen>
  );
}

/** Выбор доступа к филиалам: «все» или список. */
function BranchAccess({ all, ids, branches, onChange, disabled }: { all: boolean; ids: string[]; branches: Branch[]; onChange: (all: boolean, ids: string[]) => void; disabled?: boolean }) {
  const m = useMsg(),
    c = useColors();
  return (
    <View style={{ gap: 10 }}>
      <SectionLabel>{m("st.branches")}</SectionLabel>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Txt weight="600" style={{ flex: 1 }}>
          {m("st.allBranches")}
        </Txt>
        <Switch accessibilityLabel={m("st.allBranches")} disabled={disabled} value={all} onValueChange={(v) => onChange(v, ids)} trackColor={{ true: c.accent, false: c.lineStrong }} thumbColor="#ffffff" />
      </View>
      {!all && <MultiChips disabled={disabled} values={ids} onChange={(v) => onChange(false, v)} items={branches.map((b) => ({ value: b.id, label: b.name }))} />}
    </View>
  );
}

function InviteSheet({ open, roles, branches, onClose, onDone }: { open: boolean; roles: Role[]; branches: Branch[]; onClose: () => void; onDone: (email: string, mailed: boolean) => void }) {
  const s = useSession(),
    m = useMsg();
  const roleName = useRoleName();
  const blank = { email: "", fullName: "", roleId: "", position: "", allBranches: branches.length <= 1, branchIds: branches.length === 1 ? [branches[0]!.id] : ([] as string[]) };
  const [f, setF] = useState(blank),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  const roleId = f.roleId || roles.find((r) => r.name === "Кассир")?.id || roles[0]?.id || "";
  const close = () => {
    setF(blank);
    setFields({});
    setError(null);
    onClose();
  };
  const send = async () => {
    setFields({});
    setError(null);
    if (!f.allBranches && !f.branchIds.length) return setFields({ branchIds: m("st.pickBranch") });
    const p = inviteStaffSchema.safeParse({ email: f.email.trim(), fullName: f.fullName, roleId, position: f.position.trim() || null, allBranches: f.allBranches, branchIds: f.allBranches ? [] : f.branchIds });
    if (!p.success) return setFields(issuesToFields(p.error.issues));
    setBusy(true);
    try {
      const r = await s.client.request<{ inviteSent: boolean }>("/staff/invite", { body: p.data });
      const email = p.data.email;
      setF(blank);
      onDone(email, r.inviteSent);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={close} title={m("st.invite")} full footer={<Btn title={m("st.send")} icon="paper-plane-outline" busy={busy} disabled={!f.email.trim() || !f.fullName.trim() || !roleId} onPress={() => void send()} />}>
      <Txt muted size={14}>
        {m("st.inviteHint")}
      </Txt>
      <ErrorText error={error} />
      <Field inCard={false} label={m("st.email")} icon="mail-outline" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" value={f.email} onChangeText={(email) => setF((v) => ({ ...v, email }))} />
      <FieldError text={fields.email} />
      <Field inCard={false} label={m("st.name")} icon="person-outline" placeholder={m("st.namePh")} value={f.fullName} onChangeText={(fullName) => setF((v) => ({ ...v, fullName }))} maxLength={120} />
      <FieldError text={fields.fullName} />
      <SectionLabel>{m("st.role")}</SectionLabel>
      <Chips value={roleId} onChange={(id) => setF((v) => ({ ...v, roleId: id }))} items={roles.map((r) => ({ value: r.id, label: roleName(r.name) }))} />
      <Field inCard={false} label={m("st.position")} icon="briefcase-outline" placeholder={m("st.positionPh")} value={f.position} onChangeText={(position) => setF((v) => ({ ...v, position }))} maxLength={120} />
      <BranchAccess all={f.allBranches} ids={f.branchIds} branches={branches} onChange={(allBranches, branchIds) => setF((v) => ({ ...v, allBranches, branchIds }))} />
      <FieldError text={fields.branchIds} />
    </Sheet>
  );
}

function MemberSheet({ member, roles, branches, onClose, onSaved, onFire }: { member: Member | null; roles: Role[]; branches: Branch[]; onClose: () => void; onSaved: () => void; onFire: (p: Member) => void }) {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const roleName = useRoleName();
  const key = member?.id ?? "";
  const init = (p: Member | null) => ({ key: p?.id ?? "", roleId: p?.role.id ?? "", position: p?.position ?? "", status: p?.status ?? "ACTIVE", allBranches: p?.allBranches ?? false, branchIds: p?.branchIds ?? [] });
  const [f, setF] = useState(init(member));
  if (f.key !== key) setF(init(member));
  const [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [busy, setBusy] = useState(false);
  if (!member) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const self = member.id === s.me?.membership?.id;
  const locked = member.isOwner || self;
  const save = async () => {
    setFields({});
    setError(null);
    if (!locked && !f.allBranches && !f.branchIds.length) return setFields({ branchIds: m("st.pickBranch") });
    // Владельцу и себе — только должность: роль, статус и филиалы сервер не даст поменять.
    const body = locked ? { position: f.position.trim() || null } : { roleId: f.roleId, position: f.position.trim() || null, allBranches: f.allBranches, branchIds: f.allBranches ? [] : f.branchIds, ...(member.status !== "INVITED" ? { status: f.status as "ACTIVE" | "SUSPENDED" } : {}) };
    const p = updateStaffSchema.safeParse(body);
    if (!p.success) return setFields(issuesToFields(p.error.issues));
    setBusy(true);
    try {
      await s.client.request(`/staff/${member.id}`, { method: "PATCH", body: p.data });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={!!member}
      onClose={onClose}
      title={member.user.fullName || member.user.email}
      full
      footer={
        <View style={{ gap: 8 }}>
          <Btn title={m("set.save")} busy={busy} onPress={() => void save()} />
          {!locked && <Btn title={m("st.fire")} kind="ghost" icon="person-remove-outline" onPress={() => onFire(member)} />}
        </View>
      }
    >
      <Txt muted size={14}>
        {[member.user.email, member.user.phone, member.user.lastLoginAt ? m("st.lastLogin", { d: new Date(member.user.lastLoginAt).toLocaleDateString(s.locale === "en" ? "en-GB" : "ru-RU") }) : m("st.never")].filter(Boolean).join(" · ")}
      </Txt>
      {locked && <Notice tone="warn" icon="lock-closed-outline">{member.isOwner ? m("st.ownerLocked") : m("st.selfLocked")}</Notice>}
      <ErrorText error={error} />
      {!locked && (
        <>
          <SectionLabel>{m("st.role")}</SectionLabel>
          <Chips value={f.roleId} onChange={(roleId) => setF((v) => ({ ...v, roleId }))} items={roles.map((r) => ({ value: r.id, label: roleName(r.name) }))} />
          <FieldError text={fields.roleId} />
        </>
      )}
      <Field inCard={false} label={m("st.position")} icon="briefcase-outline" placeholder={m("st.positionPh")} value={f.position} onChangeText={(position) => setF((v) => ({ ...v, position }))} maxLength={120} />
      {!locked && (
        <>
          <BranchAccess all={f.allBranches} ids={f.branchIds} branches={branches} onChange={(allBranches, branchIds) => setF((v) => ({ ...v, allBranches, branchIds }))} />
          <FieldError text={fields.branchIds} />
          <SectionLabel>{m("st.access")}</SectionLabel>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Txt weight="600">{m(`st.s.${f.status}` as const)}</Txt>
              <Txt muted size={14}>
                {member.status === "INVITED" ? m("st.pending") : m("st.accessOn")}
              </Txt>
            </View>
            {member.status !== "INVITED" && (
              <Switch
                accessibilityLabel={m("st.access")}
                value={f.status === "ACTIVE"}
                onValueChange={(on) => setF((v) => ({ ...v, status: on ? "ACTIVE" : "SUSPENDED" }))}
                trackColor={{ true: c.accent, false: c.lineStrong }}
                thumbColor="#ffffff"
              />
            )}
          </View>
        </>
      )}
    </Sheet>
  );
}
