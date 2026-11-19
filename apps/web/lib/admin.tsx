"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Field, IconButton, Modal } from "@kassa/ui";
import { ApiError } from "./api";
import { useI18n } from "./i18n";

/** Общие типы и мелкие компоненты админ-панели платформы. */

export type OrgStatus = "ACTIVE" | "PENDING" | "BLOCKED";

export interface Paged<T> {
  total: number;
  page: number;
  pageSize: number;
  items: T[];
}

export const ORG_STATUS: Record<OrgStatus, { label: string; tone: "ok" | "warn" | "bad" }> = {
  ACTIVE: { label: "Активна", tone: "ok" },
  PENDING: { label: "На модерации", tone: "warn" },
  BLOCKED: { label: "Заблокирована", tone: "bad" },
};

export const PLAN_LABEL: Record<string, string> = { FREE: "Бесплатный", STANDARD: "Стандарт", UNLIMITED: "Без ограничений" };
export const SUB_STATUS: Record<string, string> = { TRIAL: "пробный", ACTIVE: "оплачен", PAST_DUE: "просрочен", CANCELLED: "отменён", TRIAL_ENDED: "пробный закончился" };
export const TAX_REGIME_LABEL: Record<string, string> = {
  GENERAL: "Общеустановленный",
  SIMPLIFIED: "Упрощённая декларация",
  SELF_EMPLOYED: "Самозанятый",
  FARM: "КХ / ФХ",
};

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Что-то пошло не так. Попробуйте ещё раз.");

export const fmtDate = (v: string | null | undefined, time = false) =>
  v ? new Date(v).toLocaleString("ru-RU", time ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" } : { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

export function OrgStatusBadge({ status }: { status: OrgStatus }) {
  const s = ORG_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between gap-4 border-t border-line pt-3 text-sm text-ink-2">
      <span className="tnum">
        {from}–{Math.min(page * pageSize, total)} {t("common.of")} {total}
      </span>
      <span className="flex items-center gap-1">
        <IconButton label={t("common.prevPage")} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={18} />
        </IconButton>
        <span className="tnum px-2">
          {page} / {pages}
        </span>
        <IconButton label={t("common.nextPage")} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          <ChevronRight size={18} />
        </IconButton>
      </span>
    </div>
  );
}

/**
 * Подтверждение опасного действия. Если нужна причина — она обязательна и уходит в журнал администратора.
 */
export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  danger,
  withReason,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  withReason?: boolean;
  busy?: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const submit = () => {
    if (withReason && reason.trim().length < 3) return setError("Укажите причину — она попадёт в журнал");
    onConfirm(reason.trim());
  };
  return (
    <Modal
      open={open}
      onClose={() => {
        setReason("");
        setError("");
        onClose();
      }}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Отмена</Button>
          <Button variant={danger ? "danger" : "primary"} disabled={busy} onClick={submit}>
            {busy ? "Подождите…" : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-base text-ink-2">{description}</div>
      {withReason && (
        <Field label="Причина" error={error} className="mt-4">
          <textarea
            autoFocus
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError("");
            }}
            className="w-full resize-none rounded-md border border-line-strong bg-surface px-3 py-2 text-base text-ink outline-none focus:border-accent-ink"
            placeholder="Например: жалоба покупателя, просрочка оплаты"
            maxLength={500}
          />
        </Field>
      )}
    </Modal>
  );
}
