"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Download, FileCheck2, KeyRound, LogOut, RefreshCw } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, formatMoney, useToast } from "@kassa/ui";
import { api, ApiError } from "@/lib/api";
import { useEsfMsg } from "@/lib/messages/esf";
import { NcaError, keyCertificate, signPlain, signXml } from "@/lib/ncalayer";
import { useSession } from "@/lib/session";

type Settings = { mode: "test" | "prod"; tin: string | null; session: { mode: string; until: string } | null };
type Doc = { id: string; type: string; number: string; total: number; status: string; externalId: string | null; externalStatus: string | null; error: string | null; payload: { esfRegistrationNumber?: string | null } | null };

const TONE: Record<string, "ok" | "bad" | "info" | "neutral"> = { ACCEPTED: "ok", REJECTED: "bad", CANCELLED: "bad", SENT: "info" };

// отправка одного ЭСФ или СНТ: вход по ЭЦП -> подпись тела -> отправка -> статус
export function EsfModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, dateLocale } = useEsfMsg();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const settings = useQuery({ queryKey: ["esf", "settings"], queryFn: () => api<Settings>("/esf/settings") });
  const doc = useQuery({ queryKey: ["documents", "one", id], queryFn: () => api<Doc>(`/documents/${id}`) });
  const [iin, setIin] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const s = settings.data;
  const d = doc.data;
  const snt = d?.type === "SNT";
  const loggedIn = !!s?.session && new Date(s.session.until).getTime() > Date.now();
  // у ИП ИИН подписанта = ИИН компании, подставляем сразу
  useEffect(() => {
    if (s?.tin && !iin) setIin(s.tin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s?.tin]);

  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    try {
      await fn();
    } catch (e) {
      const text = e instanceof NcaError ? (e.kind === "not_running" ? t("noNca") : e.kind === "cancelled" ? t("cancelled") : e.message) : e instanceof ApiError ? e.message : String(e);
      toast({ tone: "bad", title: text });
      if (e instanceof ApiError && e.code === "esf_session") await qc.invalidateQueries({ queryKey: ["esf", "settings"] });
    } finally {
      setBusy(null);
    }
  };
  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ["esf", "settings"] });
    await qc.invalidateQueries({ queryKey: ["documents"] });
  };

  const setMode = (mode: string) => run("mode", async () => {
    await api("/esf/settings", { method: "PUT", body: { mode } });
    await refreshAll();
  });
  const login = () => run("login", async () => {
    const { authTicketXml } = await api<{ authTicketXml: string }>("/esf/ticket", { body: { iin: (iin || s?.tin || "").trim() } });
    const signed = await signXml(authTicketXml);
    await api("/esf/session", { body: { signedAuthTicket: signed } });
    await refreshAll();
  });
  const logout = () => run("logout", async () => {
    await api("/esf/session", { method: "DELETE" });
    await refreshAll();
  });
  const send = () => run("send", async () => {
    setErrors([]);
    const { base64 } = await api<{ xml: string; base64: string }>(`/esf/documents/${id}/xml`, { method: "POST" });
    const certificate = await keyCertificate();
    const signature = await signPlain(base64);
    const r = await api<{ ok: boolean; errors: string[] }>(`/esf/documents/${id}/send`, { body: { signature, certificate, signatureType: "COMPANY" } });
    if (r.ok) toast({ tone: "ok", title: snt ? t("sentSnt") : t("sent") });
    else {
      setErrors(r.errors);
      toast({ tone: "bad", title: snt ? t("declinedSnt") : t("declined") });
    }
    await refreshAll();
  });
  const status = () => run("status", async () => {
    await api(`/esf/documents/${id}/status`, { method: "POST" });
    await refreshAll();
  });

  // образцы СНТ, созданных вручную на портале: по ним сверяем наш формат
  const sample = () => run("sample", async () => {
    const list = await api<{ id: string | null; status: string | null; registrationNumber: string | null; body: string | null }[]>("/esf/samples?kind=snt");
    if (!list.length) return void toast({ tone: "info", title: t("sampleNone") });
    const text = list.map((x) => `<!-- id ${x.id ?? ""} · ${x.status ?? ""} · ${x.registrationNumber ?? ""} -->\n${x.body ?? ""}`).join("\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "application/xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "snt-samples.xml";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast({ tone: "ok", title: t("sampleSaved") });
  });

  const canSend = d && (d.status === "DRAFT" || d.status === "REJECTED");
  const shownErrors = errors.length ? errors : d?.status === "REJECTED" && d.error ? d.error.split("\n") : [];

  return (
    <Modal open onClose={onClose} side title={d ? (snt ? t("titleSnt", { n: d.number }) : t("title", { n: d.number })) : t("esf")} description={d ? formatMoney(d.total) : undefined} footer={<Button onClick={onClose}>{t("close")}</Button>}>
      <div className="flex flex-col gap-6">
        {d && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={TONE[d.status] ?? "neutral"}>{t(`st.${d.status}` as never)}</Badge>
            {d.externalStatus && <span className="code text-sm text-ink-3">{d.externalStatus}</span>}
            {d.payload?.esfRegistrationNumber && <span className="text-sm text-ink-2">{t("regNum")}: <span className="code">{d.payload.esfRegistrationNumber}</span></span>}
          </div>
        )}

        {s && can("settings.integration.manage") && (
          <Field label={t("mode")} hint={t("modeHint")}>
            <Select value={s.mode} disabled={!!busy} onChange={(e) => void setMode(e.target.value)}>
              <option value="test">{t("mode.test")}</option>
              <option value="prod">{t("mode.prod")}</option>
            </Select>
          </Field>
        )}

        {s && !s.tin && <p className="text-sm text-warn">{t("noBin")}</p>}

        {s && !loggedIn ? (
          <section className="flex flex-col gap-3">
            <p className="text-sm text-ink-2">{t("loginText")}</p>
            <Field label={t("iin")}>
              <Input numeric inputMode="numeric" maxLength={12} value={iin} onChange={(e) => setIin(e.target.value.replace(/\D/g, ""))} placeholder="870101300128" />
            </Field>
            <div>
              <Button variant="primary" icon={<KeyRound size={16} />} disabled={!!busy || !s.tin || iin.length !== 12} onClick={() => void login()}>
                {busy === "login" ? t("signing") : t("login")}
              </Button>
            </div>
          </section>
        ) : s ? (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ok">{t("loggedIn", { t: new Date(s.session!.until).toLocaleTimeString(dateLocale, { hour: "2-digit", minute: "2-digit" }) })}</p>
              <Button variant="ghost" icon={<LogOut size={16} />} disabled={!!busy} onClick={() => void logout()}>
                {t("logout")}
              </Button>
            </div>
            {canSend && (
              <>
                <p className="text-sm text-ink-2">{snt ? t("sendTextSnt") : t("sendText")}</p>
                <div>
                  <Button variant="primary" icon={<FileCheck2 size={16} />} disabled={!!busy} onClick={() => void send()}>
                    {busy === "send" ? t("signing") : t("send")}
                  </Button>
                </div>
              </>
            )}
            {snt && (
              <div className="flex flex-col gap-1 border-t border-line pt-3">
                <div>
                  <Button variant="ghost" icon={<Download size={16} />} disabled={!!busy} onClick={() => void sample()}>
                    {t("sample")}
                  </Button>
                </div>
                <p className="text-xs text-ink-3">{t("sampleHint")}</p>
              </div>
            )}
            {d?.externalId && (
              <div>
                <Button icon={<RefreshCw size={16} />} disabled={!!busy} onClick={() => void status()}>
                  {t("refresh")}
                </Button>
              </div>
            )}
          </section>
        ) : null}

        {shownErrors.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-bad">{t("errors")}</h3>
            <ul className="flex flex-col gap-1 text-sm text-ink-2">
              {shownErrors.map((e, i) => (
                <li key={i} className="code break-words">
                  {e}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-3">{snt ? t("sntFormat") : t("format")}</p>
          </section>
        )}
      </div>
    </Modal>
  );
}
