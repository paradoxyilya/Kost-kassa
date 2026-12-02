"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, PhoneCall, Plus, Send, Webhook } from "lucide-react";
import { API_SCOPES, WEBHOOK_EVENTS, apiKeyCreateSchema, smsSettingsSchema, webhookSchema, type ApiScope, type WebhookEvent } from "@kassa/shared";
import { Badge, Button, Checkbox, EmptyState, Field, Input, Modal, Select, useConfirm, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { useDemo } from "@/lib/demo";
import { useIntMsg } from "@/lib/messages/integrations";

type T = ReturnType<typeof useIntMsg>["t"];
type Key = { id: string; name: string; keyPrefix: string; scopes: ApiScope[]; lastUsedAt: string | null; createdAt: string };
type Hook = { id: string; url: string; events: WebhookEvent[]; isActive: boolean; last: { status: string; responseCode: number | null; createdAt: string } | null };

const errText = (e: unknown, t: T) => (e instanceof ApiError ? e.message : t("error"));
const locked = (e: unknown) => e instanceof ApiError && e.code === "plan_feature";

// поле с секретом и кнопкой скопировать
function Secret({ value, t }: { value: string; t: T }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex gap-2">
      <Input readOnly value={value} className="code" onFocus={(e) => e.currentTarget.select()} />
      <Button
        icon={done ? <Check size={16} /> : <Copy size={16} />}
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setDone(true);
        }}
      >
        {done ? t("copied") : t("copy")}
      </Button>
    </div>
  );
}

function Section({ icon, title, text, action, children }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6 first:border-0 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex max-w-[62ch] gap-3">
          <span className="mt-0.5 text-ink-3">{icon}</span>
          <div>
            <h2 className="text-md font-semibold text-ink">{title}</h2>
            <p className="mt-1 text-sm text-ink-2">{text}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ApiKeys({ t, dateLocale }: { t: T; dateLocale: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const keys = useQuery({ queryKey: ["integrations", "keys"], queryFn: () => api<Key[]>("/integrations/api-keys"), retry: false });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiScope[]>(["products:read", "stock:read"]);
  const [err, setErr] = useState("");
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (locked(keys.error)) return <p className="text-sm text-ink-3">{t("planLocked")}</p>;

  const create = async () => {
    const p = apiKeyCreateSchema.safeParse({ name, scopes });
    if (!p.success) return setErr(p.error.issues[0]!.message);
    setBusy(true);
    try {
      const r = await api<{ key: string }>("/integrations/api-keys", { body: p.data });
      setCreated(r.key);
      await qc.invalidateQueries({ queryKey: ["integrations", "keys"] });
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (k: Key) => {
    if (!(await confirm({ title: t("apiRevokeQ", { name: k.name }), danger: true, confirmLabel: t("apiRevoke") }))) return;
    try {
      await api(`/integrations/api-keys/${k.id}`, { method: "DELETE" });
      await qc.invalidateQueries({ queryKey: ["integrations", "keys"] });
    } catch (e) {
      toast({ tone: "bad", title: errText(e, t) });
    }
  };
  const close = () => {
    setOpen(false);
    setCreated(null);
    setName("");
    setErr("");
  };

  return (
    <>
      {keys.data?.length === 0 && <p className="text-sm text-ink-3">{t("apiEmpty")}</p>}
      {!!keys.data?.length && (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {keys.data.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-base text-ink">{k.name}</p>
                <p className="code text-xs text-ink-3">
                  {k.keyPrefix}… · {k.lastUsedAt ? t("apiLastUsed", { d: new Date(k.lastUsedAt).toLocaleString(dateLocale) }) : t("apiNever")}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {k.scopes.map((s) => (
                    <Badge key={s}>{t(`scope.${s}`)}</Badge>
                  ))}
                </div>
              </div>
              <Button variant="ghost" className="text-bad" onClick={() => void revoke(k)}>
                {t("apiRevoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button icon={<Plus size={16} />} onClick={() => setOpen(true)}>
          {t("apiNew")}
        </Button>
        <a href="/api/docs" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 px-3 text-base text-accent-ink hover:underline">
          <ExternalLink size={16} /> {t("apiDocs")}
        </a>
      </div>
      <Modal
        open={open}
        onClose={close}
        title={created ? t("apiCreated") : t("apiNew")}
        footer={created ? <Button onClick={close}>{t("close")}</Button> : <><Button onClick={close}>{t("cancel")}</Button><Button variant="primary" disabled={busy} onClick={() => void create()}>{t("save")}</Button></>}
      >
        {created ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ink-2">{t("apiOnce")}</p>
            <Secret value={created} t={t} />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field label={t("apiName")}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("apiNamePh")} autoFocus />
            </Field>
            <div>
              <p className="mb-1 text-sm font-medium text-ink">{t("apiScopes")}</p>
              {API_SCOPES.map((s) => (
                <Checkbox key={s} label={t(`scope.${s}`)} checked={scopes.includes(s)} onChange={(e) => setScopes((v) => (e.target.checked ? [...v, s] : v.filter((x) => x !== s)))} />
              ))}
            </div>
            {err && <p className="text-sm text-bad">{err}</p>}
          </div>
        )}
      </Modal>
    </>
  );
}

function Webhooks({ t, dateLocale }: { t: T; dateLocale: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const hooks = useQuery({ queryKey: ["integrations", "hooks"], queryFn: () => api<Hook[]>("/integrations/webhooks"), retry: false });
  const [edit, setEdit] = useState<Hook | "new" | null>(null);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(["sale.completed"]);
  const [active, setActive] = useState(true);
  const [secret, setSecret] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Hook | null>(null);
  const deliveries = useQuery({ queryKey: ["integrations", "deliveries", log?.id], queryFn: () => api<{ id: string; event: string; status: string; attempts: number; responseCode: number | null; createdAt: string }[]>(`/integrations/webhooks/${log!.id}/deliveries`), enabled: !!log });
  if (locked(hooks.error)) return null;

  const openEdit = (h: Hook | "new") => {
    setEdit(h);
    setUrl(h === "new" ? "" : h.url);
    setEvents(h === "new" ? ["sale.completed"] : h.events);
    setActive(h === "new" ? true : h.isActive);
    setSecret(null);
    setErr("");
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ["integrations", "hooks"] });
  const save = async () => {
    const p = webhookSchema.safeParse({ url, events, isActive: active });
    if (!p.success) return setErr(p.error.issues[0]!.message);
    setBusy(true);
    try {
      if (edit === "new") setSecret((await api<{ secret: string }>("/integrations/webhooks", { body: p.data })).secret);
      else {
        await api(`/integrations/webhooks/${(edit as Hook).id}`, { method: "PATCH", body: p.data });
        setEdit(null);
      }
      await refresh();
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const test = async (h: Hook) => {
    try {
      const r = await api<{ ok: boolean; code: number; error?: string }>(`/integrations/webhooks/${h.id}/test`, { method: "POST" });
      toast(r.ok ? { tone: "ok", title: t("hookTestOk", { code: r.code }) } : { tone: "bad", title: t("hookTestBad", { e: r.error ?? `HTTP ${r.code}` }) });
    } catch (e) {
      toast({ tone: "bad", title: errText(e, t) });
    }
  };
  const remove = async (h: Hook) => {
    if (!(await confirm({ title: t("hookDelQ", { url: h.url }), danger: true, confirmLabel: t("del") }))) return;
    await api(`/integrations/webhooks/${h.id}`, { method: "DELETE" }).catch((e) => toast({ tone: "bad", title: errText(e, t) }));
    await refresh();
  };

  return (
    <Section icon={<Webhook size={20} />} title={t("hookTitle")} text={t("hookText")} action={<Button icon={<Plus size={16} />} onClick={() => openEdit("new")}>{t("hookNew")}</Button>}>
      {hooks.data?.length === 0 && <p className="text-sm text-ink-3">{t("hookEmpty")}</p>}
      {!!hooks.data?.length && (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {hooks.data.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="code truncate text-sm text-ink">{h.url}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <Badge tone={h.isActive ? "ok" : "neutral"}>{h.isActive ? t("hookActive") : t("hookOff")}</Badge>
                  {h.events.map((e) => (
                    <Badge key={e}>{t(`ev.${e}`)}</Badge>
                  ))}
                </div>
                {h.last && <p className="mt-1 text-xs text-ink-3">{t("hookLast", { s: `${t(`st.${h.last.status}` as never)}${h.last.responseCode ? ` · ${h.last.responseCode}` : ""} · ${new Date(h.last.createdAt).toLocaleString(dateLocale)}` })}</p>}
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" onClick={() => void test(h)}>{t("hookTest")}</Button>
                <Button variant="ghost" onClick={() => setLog(h)}>{t("hookLog")}</Button>
                <Button variant="ghost" onClick={() => openEdit(h)}>✎</Button>
                <Button variant="ghost" className="text-bad" onClick={() => void remove(h)}>{t("del")}</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={t("hookNew")}
        footer={secret ? <Button onClick={() => setEdit(null)}>{t("close")}</Button> : <><Button onClick={() => setEdit(null)}>{t("cancel")}</Button><Button variant="primary" disabled={busy} onClick={() => void save()}>{t("save")}</Button></>}
      >
        {secret ? (
          <div className="flex flex-col gap-3">
            <p className="text-base text-ink-2">{t("apiOnce")}</p>
            <Field label={t("hookSecret")}>
              <Secret value={secret} t={t} />
            </Field>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field label={t("hookUrl")}>
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://shop.kz/kassa-hook" className="code" />
            </Field>
            <div>
              <p className="mb-1 text-sm font-medium text-ink">{t("hookEvents")}</p>
              {WEBHOOK_EVENTS.map((ev) => (
                <Checkbox key={ev} label={t(`ev.${ev}`)} hint={ev} checked={events.includes(ev)} onChange={(e) => setEvents((v) => (e.target.checked ? [...v, ev] : v.filter((x) => x !== ev)))} />
              ))}
            </div>
            {edit !== "new" && <Checkbox label={t("hookActive")} checked={active} onChange={(e) => setActive(e.target.checked)} />}
            {err && <p className="text-sm text-bad">{err}</p>}
          </div>
        )}
      </Modal>
      <Modal open={!!log} onClose={() => setLog(null)} title={t("hookLog")} footer={<Button onClick={() => setLog(null)}>{t("close")}</Button>}>
        <ul className="flex flex-col divide-y divide-line text-sm">
          {deliveries.data?.map((d) => (
            <li key={d.id} className="flex justify-between gap-3 py-2">
              <span className="text-ink">{t(`ev.${d.event}` as never)}</span>
              <span className="text-ink-3">
                {t(`st.${d.status}` as never)}
                {d.responseCode ? ` · ${d.responseCode}` : ""} · {new Date(d.createdAt).toLocaleString(dateLocale)}
              </span>
            </li>
          ))}
        </ul>
      </Modal>
    </Section>
  );
}

function SmsSettings({ t }: { t: T }) {
  const qc = useQueryClient();
  const toast = useToast();
  const s = useQuery({ queryKey: ["sms", "settings"], queryFn: () => api<{ provider: "test" | "mobizon" | null; sender: string | null; hasKey: boolean }>("/sms/settings"), retry: false });
  const [provider, setProvider] = useState<"test" | "mobizon" | "">("");
  const [apiKey, setKey] = useState("");
  const [sender, setSender] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (locked(s.error)) return null;
  const prov = provider || s.data?.provider || "test";
  const save = async () => {
    setErr("");
    const p = smsSettingsSchema.safeParse({ provider: prov, apiKey: apiKey || undefined, sender: (sender ?? s.data?.sender ?? "") || undefined });
    if (!p.success) return setErr(p.error.issues[0]!.message);
    setBusy(true);
    try {
      await api("/sms/settings", { method: "PUT", body: p.data });
      setKey("");
      await qc.invalidateQueries({ queryKey: ["sms"] });
      toast({ tone: "ok", title: t("smsSaved") });
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section icon={<Send size={20} />} title={t("smsTitle")} text={t("smsText")} action={<Badge tone={s.data?.provider ? "ok" : "neutral"}>{s.data?.provider ? t(`prov.${s.data.provider}`) : t("smsNotSet")}</Badge>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("smsProvider")}>
          <Select value={prov} onChange={(e) => setProvider(e.target.value as "test" | "mobizon")}>
            <option value="test">{t("prov.test")}</option>
            <option value="mobizon">{t("prov.mobizon")}</option>
          </Select>
        </Field>
        {prov === "mobizon" && (
          <>
            <Field label={t("smsKey")} hint={s.data?.hasKey && s.data.provider === "mobizon" ? t("smsKeySaved") : undefined}>
              <Input type="password" autoComplete="off" value={apiKey} onChange={(e) => setKey(e.target.value)} />
            </Field>
            <Field label={t("smsSender")} hint={t("smsSenderHint")} optional>
              <Input value={sender ?? s.data?.sender ?? ""} maxLength={11} onChange={(e) => setSender(e.target.value)} />
            </Field>
          </>
        )}
      </div>
      {err && <p className="text-sm text-bad">{err}</p>}
      <div>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>
          {t("save")}
        </Button>
      </div>
    </Section>
  );
}

function Telephony({ t }: { t: T }) {
  const qc = useQueryClient();
  const toast = useToast();
  const s = useQuery({ queryKey: ["telephony", "settings"], queryFn: () => api<{ enabled: boolean }>("/telephony/settings"), retry: false });
  const [url, setUrl] = useState<string | null>(null);
  if (locked(s.error)) return null;
  const enable = async () => {
    try {
      setUrl((await api<{ url: string }>("/telephony/settings", { method: "POST" })).url);
      await qc.invalidateQueries({ queryKey: ["telephony"] });
    } catch (e) {
      toast({ tone: "bad", title: errText(e, t) });
    }
  };
  const disable = async () => {
    await api("/telephony/settings", { method: "DELETE" }).catch((e) => toast({ tone: "bad", title: errText(e, t) }));
    setUrl(null);
    await qc.invalidateQueries({ queryKey: ["telephony"] });
  };
  return (
    <Section
      icon={<PhoneCall size={20} />}
      title={t("telTitle")}
      text={t("telText")}
      action={
        s.data?.enabled ? (
          <div className="flex items-center gap-2">
            <Badge tone="ok">{t("telEnabled")}</Badge>
            <Button variant="ghost" onClick={() => void enable()}>{t("telNew")}</Button>
            <Button variant="ghost" className="text-bad" onClick={() => void disable()}>{t("telOff")}</Button>
          </div>
        ) : (
          <Button onClick={() => void enable()}>{t("telOn")}</Button>
        )
      }
    >
      {url && (
        <div className="flex flex-col gap-2">
          <Field label={t("telUrl")}>
            <Secret value={url} t={t} />
          </Field>
          <p className="text-sm text-warn">{t("telOnce")}</p>
        </div>
      )}
      <p className="text-xs text-ink-3">{t("telFormat")}</p>
    </Section>
  );
}

export function IntegrationsSettings() {
  const { t, dateLocale } = useIntMsg();
  const { demo } = useDemo();
  if (demo) return <EmptyState title={t("tab")}>{t("planLocked")}</EmptyState>;
  return (
    <div className="flex flex-col gap-8">
      <Section icon={<KeyRound size={20} />} title={t("apiTitle")} text={t("apiText")}>
        <ApiKeys t={t} dateLocale={dateLocale} />
      </Section>
      <Webhooks t={t} dateLocale={dateLocale} />
      <SmsSettings t={t} />
      <Telephony t={t} />
    </div>
  );
}
