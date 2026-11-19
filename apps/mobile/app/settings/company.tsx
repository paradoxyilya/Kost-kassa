import { useEffect, useState } from "react";
import { Linking, Switch, View } from "react-native";
import { router } from "expo-router";
import { bonusSettingsSchema, updateOrganizationSchema } from "@kassa/shared";
import type { I18nKey } from "@kassa/i18n";
import { useSession } from "../../src/session";
import { useMsg } from "../../src/messages";
import { useResource } from "../../src/hooks";
import { ApiError } from "../../src/core/api-client";
import { bpToPercent, percentToBp } from "../../src/core/percent";
import { Btn, Busy, Card, ErrorText, Field, FieldError, IconBtn, Notice, Screen, SectionLabel, Segments, Txt, useColors } from "../../src/ui";

interface Organization {
  name: string;
  legalName: string | null;
  legalForm: "TOO" | "IP" | "OTHER";
  bin: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  isVatPayer: boolean;
  vatRateBp: number;
  defaultLocale: "ru" | "kk" | "en";
  costingMethod: "AVERAGE" | "FIFO";
}
interface Subscription {
  plan: string;
  planName: string;
  status: string;
  trialDaysLeft: number | null;
  limits: Record<"employees" | "registers" | "branches", number | null>;
  usage: Record<"employees" | "registers" | "branches", number>;
}
type Form = Omit<Organization, "legalName" | "bin" | "address" | "phone" | "email" | "vatRateBp"> & { legalName: string; bin: string; address: string; phone: string; email: string; vatRate: string };

const toForm = (o: Organization): Form => ({
  name: o.name,
  legalName: o.legalName ?? "",
  legalForm: o.legalForm,
  bin: o.bin ?? "",
  address: o.address ?? "",
  phone: o.phone ?? "",
  email: o.email ?? "",
  isVatPayer: o.isVatPayer,
  vatRate: bpToPercent(o.vatRateBp),
  defaultLocale: o.defaultLocale,
  costingMethod: o.costingMethod,
});


/** Настройки компании: реквизиты, налоги, бонусная программа, тариф. Без права — только просмотр. */
export default function Company() {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const canEdit = s.can("settings.organization.manage");
  const org = useResource<Organization>("/organization");
  const sub = useResource<Subscription>("/subscription");
  const bonus = useResource<{ bonusEarnBp: number; bonusMaxSpendBp: number }>("/customers/bonus-settings", s.can("crm.customer.view"));
  const [form, setForm] = useState<Form | null>(null),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (org.data) setForm(toForm(org.data));
  }, [org.data]);
  const set = (p: Partial<Form>) => {
    setSaved(false);
    setForm((f) => (f ? { ...f, ...p } : f));
  };
  const changed = !!form && !!org.data && JSON.stringify(form) !== JSON.stringify(toForm(org.data));

  const save = async () => {
    if (!form) return;
    setFields({});
    setError(null);
    const vatRateBp = percentToBp(form.vatRate);
    if (vatRateBp === null) return setFields({ vatRate: m("co.percent", { max: 100 }) });
    const orNull = (v: string) => v.trim() || null;
    const p = updateOrganizationSchema.safeParse({
      name: form.name,
      legalName: orNull(form.legalName),
      legalForm: form.legalForm,
      bin: orNull(form.bin),
      address: orNull(form.address),
      phone: orNull(form.phone),
      email: orNull(form.email),
      isVatPayer: form.isVatPayer,
      vatRateBp,
      defaultLocale: form.defaultLocale,
      costingMethod: form.costingMethod,
    });
    if (!p.success) return setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      await s.client.request<Organization>("/organization", { method: "PATCH", body: p.data });
      await Promise.all([org.reload(), s.reload()]);
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k === "vatRateBp" ? "vatRate" : k, v])));
      else setError(e);
    } finally {
      setBusy(false);
    }
  };

  const f = form;
  return (
    <Screen
      title={m("co.title")}
      subtitle={s.me?.organization?.name}
      left={<IconBtn icon="chevron-back" label={s.t("common.back")} onPress={() => router.back()} />}
      footer={canEdit && changed ? <Btn title={m("set.save")} big busy={busy} onPress={() => void save()} /> : undefined}
    >
      {!canEdit && <Notice tone="warn" icon="lock-closed-outline">{m("co.readOnly")}</Notice>}
      {saved && <Notice tone="ok" icon="checkmark-circle">{m("set.saved")}</Notice>}
      <ErrorText error={error || org.error} />
      {org.loading && !f && <Busy />}
      {f && (
        <>
          <SectionLabel>{m("co.details")}</SectionLabel>
          <Card>
            <Txt muted size={14}>
              {m("co.detailsHint")}
            </Txt>
            <Field label={m("co.name")} icon="storefront-outline" value={f.name} onChangeText={(name) => set({ name })} editable={canEdit} maxLength={120} />
            <FieldError text={fields.name} />
            <Txt muted size={14} weight="600">
              {m("co.form")}
            </Txt>
            <Segments inCard
              value={f.legalForm}
              onChange={(legalForm) => canEdit && set({ legalForm })}
              items={[
                { value: "IP", label: m("co.ip") },
                { value: "TOO", label: m("co.too") },
                { value: "OTHER", label: m("co.other") },
              ]}
            />
            <Field label={m("co.bin")} icon="id-card-outline" value={f.bin} onChangeText={(bin) => set({ bin: bin.replace(/\D/g, "") })} keyboardType="number-pad" maxLength={12} editable={canEdit} />
            <FieldError text={fields.bin} />
            <Field label={m("co.legalName")} value={f.legalName} onChangeText={(legalName) => set({ legalName })} placeholder={m("co.legalNamePh")} editable={canEdit} maxLength={200} />
            <FieldError text={fields.legalName} />
            <Field label={m("co.address")} icon="location-outline" value={f.address} onChangeText={(address) => set({ address })} editable={canEdit} maxLength={300} />
            <Field label={m("co.phone")} icon="call-outline" value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" placeholder="+7 700 000 00 00" editable={canEdit} maxLength={20} />
            <Field label={m("co.email")} icon="mail-outline" value={f.email} onChangeText={(email) => set({ email })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={canEdit} />
            <FieldError text={fields.email} />
          </Card>

          <SectionLabel>{m("co.taxes")}</SectionLabel>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Txt weight="600">{m("co.vatPayer")}</Txt>
                <Txt muted size={14}>
                  {m("co.vatPayerHint")}
                </Txt>
              </View>
              <Switch accessibilityLabel={m("co.vatPayer")} disabled={!canEdit} value={f.isVatPayer} onValueChange={(isVatPayer) => set({ isVatPayer })} trackColor={{ true: c.accent, false: c.lineStrong }} thumbColor="#ffffff" />
            </View>
            {f.isVatPayer && (
              <>
                <Field label={m("co.vatRate")} icon="calculator-outline" value={f.vatRate} onChangeText={(vatRate) => set({ vatRate })} keyboardType="decimal-pad" editable={canEdit} maxLength={6} />
                <FieldError text={fields.vatRate} />
              </>
            )}
            <Txt muted size={14} weight="600">
              {m("co.costing")}
            </Txt>
            <Segments inCard
              value={f.costingMethod}
              onChange={(costingMethod) => canEdit && set({ costingMethod })}
              items={[
                { value: "AVERAGE", label: m("co.average") },
                { value: "FIFO", label: "FIFO" },
              ]}
            />
            <Txt muted size={14} weight="600">
              {m("co.docLang")}
            </Txt>
            <Segments inCard
              value={f.defaultLocale}
              onChange={(defaultLocale) => canEdit && set({ defaultLocale })}
              items={[
                { value: "kk", label: "Қазақша" },
                { value: "ru", label: "Русский" },
                { value: "en", label: "English" },
              ]}
            />
          </Card>
        </>
      )}

      {bonus.data && <BonusCard initial={bonus.data} canEdit={canEdit} reload={bonus.reload} />}
      {sub.data && <PlanCard sub={sub.data} />}

      <Btn title={m("co.openSite")} kind="ghost" icon="open-outline" onPress={() => void Linking.openURL(`${s.server}/settings`)} />
    </Screen>
  );
}

function BonusCard({ initial, canEdit, reload }: { initial: { bonusEarnBp: number; bonusMaxSpendBp: number }; canEdit: boolean; reload: () => Promise<void> }) {
  const s = useSession(),
    m = useMsg();
  const pct = bpToPercent;
  const [earn, setEarn] = useState(pct(initial.bonusEarnBp)),
    [spend, setSpend] = useState(pct(initial.bonusMaxSpendBp)),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState<unknown>(null),
    [saved, setSaved] = useState(false),
    [busy, setBusy] = useState(false);
  const changed = earn !== pct(initial.bonusEarnBp) || spend !== pct(initial.bonusMaxSpendBp);
  const save = async () => {
    setFields({});
    setError(null);
    const bonusEarnBp = percentToBp(earn, 50),
      bonusMaxSpendBp = percentToBp(spend, 99);
    if (bonusEarnBp === null) return setFields({ bonusEarnBp: m("co.percent", { max: 50 }) });
    if (bonusMaxSpendBp === null) return setFields({ bonusMaxSpendBp: m("co.percent", { max: 99 }) });
    const p = bonusSettingsSchema.safeParse({ bonusEarnBp, bonusMaxSpendBp });
    if (!p.success) return setFields(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
    setBusy(true);
    try {
      await s.client.request("/customers/bonus-settings", { method: "PUT", body: p.data });
      await reload();
      setSaved(true);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setFields(e.fields);
      else setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SectionLabel>{m("co.bonus")}</SectionLabel>
      <Card>
        <Txt muted size={14}>
          {m("co.bonusHint")}
        </Txt>
        {saved && <Notice tone="ok" icon="checkmark-circle">{m("co.bonusSaved")}</Notice>}
        <ErrorText error={error} />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label={m("co.bonusEarn")} icon="gift-outline" value={earn} onChangeText={(v) => { setSaved(false); setEarn(v); }} keyboardType="decimal-pad" editable={canEdit} maxLength={5} />
            <FieldError text={fields.bonusEarnBp} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label={m("co.bonusSpend")} icon="wallet-outline" value={spend} onChangeText={(v) => { setSaved(false); setSpend(v); }} keyboardType="decimal-pad" editable={canEdit} maxLength={5} />
            <FieldError text={fields.bonusMaxSpendBp} />
          </View>
        </View>
        {earn.trim() === "0" && (
          <Txt faint size={13}>
            {m("co.bonusOff")}
          </Txt>
        )}
        {canEdit && changed && <Btn title={m("set.save")} kind="secondary" busy={busy} onPress={() => void save()} />}
      </Card>
    </>
  );
}

function PlanCard({ sub }: { sub: Subscription }) {
  const s = useSession(),
    m = useMsg(),
    c = useColors();
  const planKey = `common.plan.${sub.plan}` as I18nKey;
  const planName = s.t(planKey) === planKey ? sub.planName : s.t(planKey);
  const rows = [
    ["employees", m("co.employees")],
    ["registers", m("co.registers")],
    ["branches", m("co.branches")],
  ] as const;
  return (
    <>
      <SectionLabel>{m("co.plan")}</SectionLabel>
      <Card>
        <Txt size={22} weight="800">
          {planName}
        </Txt>
        {sub.status === "TRIAL" && <Txt muted>{m("co.trial", { n: sub.trialDaysLeft ?? 0 })}</Txt>}
        {sub.status === "TRIAL_ENDED" && <Txt color={c.warn}>{m("co.trialEnded")}</Txt>}
        {rows.map(([key, label]) => {
          const max = sub.limits[key];
          const used = sub.usage[key];
          const over = max !== null && used >= max;
          return (
            <View key={key} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Txt>{label}</Txt>
                <Txt weight="700" color={over ? c.warn : undefined}>
                  {used} {max === null ? `· ${m("co.unlimited")}` : `/ ${max}`}
                </Txt>
              </View>
              {max !== null && (
                <View style={{ height: 6, borderRadius: 3, backgroundColor: c.sunken }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (used / Math.max(1, max)) * 100)}%`, backgroundColor: over ? c.warn : c.accent }} />
                </View>
              )}
            </View>
          );
        })}
        <Txt faint size={13}>
          {m("co.planHint")}
        </Txt>
      </Card>
    </>
  );
}
