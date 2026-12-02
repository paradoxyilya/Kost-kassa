"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import Link from "next/link";
import { PhoneIncoming, PhoneOutgoing, Plus, Send } from "lucide-react";
import { campaignSchema, smsParts } from "@kassa/shared";
import { Badge, Button, EmptyState, Field, Input, Modal, useConfirm, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { useIntMsg } from "@/lib/messages/integrations";
import { parseTenge } from "@/lib/pos";

type Campaign = { id: string; name: string; text: string; status: string; recipientCount: number; sentAt: string | null; createdAt: string; parts: number; stats: Record<string, number> };
type Call = { id: string; direction: "INBOUND" | "OUTBOUND"; fromNumber: string; toNumber: string; status: string; durationSec: number; recordingUrl: string | null; startedAt: string; customer: { id: string; fullName: string } | null };

const locked = (e: unknown) => e instanceof ApiError && e.code === "plan_feature";
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function CampaignsPanel() {
  const { t, dateLocale } = useIntMsg();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const list = useQuery({ queryKey: ["sms", "campaigns"], queryFn: () => api<Campaign[]>("/sms/campaigns"), retry: false, refetchInterval: (q) => (q.state.data?.some((c) => c.status === "SENDING") ? 4000 : false) });
  const settings = useQuery({ queryKey: ["sms", "settings"], queryFn: () => api<{ provider: string | null }>("/sms/settings"), retry: false });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [sleep, setSleep] = useState("");
  const [spent, setSpent] = useState("");
  const [tag, setTag] = useState("");
  const [preview, setPreview] = useState<{ recipients: number; withoutConsent: number } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const audience = { ...(sleep ? { lastPurchaseBeforeDays: Number(sleep) } : {}), ...(spent && parseTenge(spent) ? { minSpent: parseTenge(spent)! } : {}), ...(tag.trim() ? { tag: tag.trim() } : {}) };
  const audKey = JSON.stringify(audience);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      api<{ recipients: number; withoutConsent: number }>("/sms/preview", { body: { audience } }).then(setPreview, () => setPreview(null));
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, audKey]);

  if (locked(list.error)) return <EmptyState icon={<Send size={24} />} title={t("campTab")}>{t("planLocked")}</EmptyState>;

  const create = async () => {
    const p = campaignSchema.safeParse({ name, text, audience });
    if (!p.success) return setErr(p.error.issues[0]!.message);
    setBusy(true);
    try {
      await api("/sms/campaigns", { body: p.data });
      await qc.invalidateQueries({ queryKey: ["sms", "campaigns"] });
      setOpen(false);
      setName("");
      setText("");
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : t("error"));
    } finally {
      setBusy(false);
    }
  };
  const send = async (c: Campaign) => {
    if (!(await confirm({ title: t("campSendQ", { name: c.name, n: c.recipientCount }), description: c.text, confirmLabel: t("campSend") }))) return;
    try {
      const r = await api<{ queued: number }>(`/sms/campaigns/${c.id}/send`, { method: "POST" });
      toast({ tone: "ok", title: t("campQueued", { n: r.queued }) });
      await qc.invalidateQueries({ queryKey: ["sms", "campaigns"] });
    } catch (e) {
      toast({ tone: "bad", title: e instanceof ApiError ? e.message : t("error") });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          {t("smsProvider")}: <Badge tone={settings.data?.provider ? "ok" : "neutral"}>{settings.data?.provider ? t(`prov.${settings.data.provider as "test" | "mobizon"}`) : t("smsNotSet")}</Badge>{" "}
          <Link href="/settings?tab=integrations" className="text-accent-ink hover:underline">
            {t("campSettings")}
          </Link>
        </p>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => (setOpen(true), setErr(""))}>
          {t("campNew")}
        </Button>
      </div>
      {list.data?.length === 0 ? (
        <EmptyState icon={<Send size={24} />} title={t("campEmpty")}>
          {t("campEmptyText")}
        </EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {list.data?.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 max-w-[60ch]">
                <p className="flex flex-wrap items-center gap-2 text-base text-ink">
                  {c.name} <Badge tone={c.status === "SENT" ? "ok" : c.status === "SENDING" ? "info" : "neutral"}>{t(`cs.${c.status}` as never)}</Badge>
                </p>
                <p className="mt-1 text-sm text-ink-2">{c.text}</p>
                <p className="mt-1 text-xs text-ink-3">
                  {t("campCount", { n: c.recipientCount })} · {t("campParts", { n: c.text.length, p: c.parts })}
                  {c.status !== "DRAFT" && ` · ${t("campStats", { s: c.stats.SENT ?? 0, f: c.stats.FAILED ?? 0 })}`} · {new Date(c.sentAt ?? c.createdAt).toLocaleString(dateLocale)}
                </p>
              </div>
              {c.status === "DRAFT" && (
                <Button icon={<Send size={16} />} onClick={() => void send(c)}>
                  {t("campSend")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        side
        title={t("campNew")}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>{t("cancel")}</Button>
            <Button variant="primary" disabled={busy} onClick={() => void create()}>
              {t("campCreate")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("campName")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("campNamePh")} />
          </Field>
          <Field label={t("campText")} hint={t("campParts", { n: text.length, p: smsParts(text) })}>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={480} rows={4} className="w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none focus:border-accent" />
          </Field>
          <div>
            <p className="mb-2 text-sm font-medium text-ink">{t("campWho")}</p>
            <p className="mb-3 text-sm text-ink-3">{t("campAll")}</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("campSleep")} optional>
                <Input numeric inputMode="numeric" value={sleep} onChange={(e) => setSleep(e.target.value.replace(/\D/g, ""))} placeholder="30" />
              </Field>
              <Field label={t("campSpent")} optional>
                <Input numeric inputMode="decimal" value={spent} onChange={(e) => setSpent(e.target.value)} placeholder="10000" />
              </Field>
              <Field label={t("campTag")} optional>
                <Input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="vip" />
              </Field>
            </div>
          </div>
          {preview && (
            <div className="rounded-md bg-sunken px-3 py-2 text-sm">
              <p className="font-medium text-ink">{t("campCount", { n: preview.recipients })}</p>
              {preview.withoutConsent > 0 && <p className="text-ink-3">{t("campNoConsent", { n: preview.withoutConsent })}</p>}
            </div>
          )}
          {err && <p className="text-sm text-bad">{err}</p>}
        </div>
      </Modal>
    </div>
  );
}

export function CallsList({ customerId, compact = false }: { customerId?: string; compact?: boolean }) {
  const { t, dateLocale } = useIntMsg();
  const calls = useQuery({ queryKey: ["telephony", "calls", customerId ?? "all"], queryFn: () => api<Call[]>(`/telephony/calls${customerId ? `?customerId=${customerId}` : ""}`), retry: false });
  if (locked(calls.error)) return compact ? null : <EmptyState title={t("callsTab")}>{t("planLocked")}</EmptyState>;
  if (compact && !calls.data?.length) return null;
  return (
    <div>
      {compact && <h3 className="mb-1 text-sm font-semibold text-ink">{t("callsTab")}</h3>}
      {calls.data?.length === 0 ? (
        <EmptyState title={t("callsEmpty")}>
          <Link href="/settings?tab=integrations" className="text-accent-ink hover:underline">
            {t("callsEmptyText")}
          </Link>
        </EmptyState>
      ) : (
        <ul className="flex flex-col">
          {calls.data?.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-0">
              <span className="flex min-w-0 items-center gap-3">
                <span className={c.status === "answered" ? "text-ok" : "text-bad"} title={c.direction === "INBOUND" ? t("callIn") : t("callOut")}>
                  {c.direction === "INBOUND" ? <PhoneIncoming size={16} /> : <PhoneOutgoing size={16} />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-ink">{compact ? (c.direction === "INBOUND" ? t("callIn") : t("callOut")) : (c.customer?.fullName ?? t("callUnknown"))}</span>
                  <span className="tnum block text-xs text-ink-3">
                    {c.direction === "INBOUND" ? c.fromNumber : c.toNumber} · {new Date(c.startedAt).toLocaleString(dateLocale)}
                  </span>
                </span>
              </span>
              <span className="shrink-0 text-right text-sm">
                <span className="tnum block text-ink">{c.status === "answered" ? mmss(c.durationSec) : t(`call.${c.status}` as never)}</span>
                {c.recordingUrl && (
                  <a href={c.recordingUrl} target="_blank" rel="noreferrer" className="text-xs text-accent-ink hover:underline">
                    {t("callRecord")}
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
