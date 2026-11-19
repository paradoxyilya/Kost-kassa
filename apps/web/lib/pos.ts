"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ShiftTotals } from "@kassa/shared";
import { api } from "./api";
import { productsKey } from "./catalog";
import { useI18n } from "./i18n";

export interface PosShift {
  id: string;
  number: number;
  status: "OPEN" | "CLOSED";
  registerId: string;
  openedAt: string;
  closedAt: string | null;
  openedBy: string;
  actualCash: number | null;
  totals: ShiftTotals;
}

export interface PosRegister {
  id: string;
  name: string;
  ofdProvider: string;
  branch: { id: string; name: string };
  shift: PosShift | null;
}

export interface PosSale {
  id: string;
  number: string;
  total: number;
  subtotal: number;
  discount: number;
  vat: number;
  change: number;
  isOffline: boolean;
  completedAt: string;
  cashier: string;
  bonusSpent: number;
  bonusEarned: number;
  customer: { id: string; fullName: string; phone: string | null; bonusBalance: number } | null;
  payments: { method: "CASH" | "CARD" | "KASPI_QR"; amount: number }[];
  fiscal: { status: "PENDING" | "SENT" | "OFFLINE" | "FAILED"; fiscalSign: string | null; receiptNumber: string | null; qrUrl: string | null } | null;
}

export const registersKey = ["pos", "registers"] as const;
export const dashboardKey = ["reports", "dashboard"] as const;

/** Кассы сотрудника и открытая смена. На кассе — первая доступная касса. */
export function useRegisters(enabled: boolean) {
  return useQuery({ queryKey: registersKey, queryFn: () => api<PosRegister[]>("/pos/registers"), enabled, refetchOnWindowFocus: true });
}

/** После продажи и операций со сменой — обновить остатки, смену и обзор. */
export function useAfterPosChange() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: registersKey });
    void qc.invalidateQueries({ queryKey: productsKey });
    void qc.invalidateQueries({ queryKey: dashboardKey });
    void qc.invalidateQueries({ queryKey: ["pos", "sales"] });
  };
}

export const openShift = (registerId: string, openingCash: number) => api<PosShift>("/pos/shifts", { body: { registerId, openingCash } });
export const closeShift = (shiftId: string, actualCash?: number) => api<PosShift>(`/pos/shifts/${shiftId}/close`, { body: actualCash == null ? {} : { actualCash } });
export const cashOperation = (shiftId: string, type: "CASH_IN" | "CASH_OUT", amount: number, reason?: string) => api<PosShift>(`/pos/shifts/${shiftId}/cash`, { body: { type, amount, reason } });
export const createSale = (body: {
  id: string;
  registerId: string;
  items: { variantId: string; quantity: number }[];
  discountPct: number;
  payments: { method: "CASH" | "CARD" | "KASPI_QR"; amount: number }[];
  cashReceived?: number;
  customerId?: string;
  bonusSpend?: number;
}) => api<PosSale>("/pos/sales", { body: { ...body, clientCreatedAt: new Date().toISOString() } });

export type PayMethod = "CASH" | "CARD" | "KASPI_QR";
export const METHOD_LABEL: Record<PayMethod, string> = { CASH: "Наличные", CARD: "Карта", KASPI_QR: "Kaspi QR" };
/** Название способа оплаты на языке интерфейса. */
export function useMethodLabel() {
  const { t } = useI18n();
  return (m: PayMethod) => (m === "CASH" ? t("pos.cash") : m === "CARD" ? t("pos.card") : m === "KASPI_QR" ? t("pos.kaspi") : m);
}

export interface SaleRow {
  id: string;
  number: string;
  type: "SALE" | "REFUND";
  total: number;
  completedAt: string;
  register: string;
  cashier: string;
  methods: PayMethod[];
  fiscal: string | null;
  positions: number;
  refundOf: string | null;
  hasRefunds: boolean;
}

export interface SalesPage {
  total: number;
  page: number;
  limit: number;
  summary: { sales: number; salesCount: number; refunds: number; refundsCount: number };
  items: SaleRow[];
}

export interface SaleDetail extends Omit<PosSale, "payments"> {
  type: "SALE" | "REFUND";
  comment: string | null;
  registerId: string;
  register: string;
  shiftNumber: number | null;
  refundOf: { id: string; number: string } | null;
  refunds: { id: string; number: string; total: number; completedAt: string }[];
  items: { id: string; name: string; unitName: string; quantity: number; price: number; discountAmount: number; total: number; vatRateBp: number; refunded: number }[];
  payments: { method: PayMethod; amount: number }[];
}

export const salesKey = ["pos", "sales"] as const;

export const refundSale = (saleId: string, body: { id: string; registerId: string; items: { saleItemId: string; quantity: number }[]; method: PayMethod; reason?: string }) =>
  api<SaleDetail>(`/pos/sales/${saleId}/refund`, { body });

/** «1 234,50» → 123450 тиын. Пусто или мусор — null. */
export function parseTenge(v: string): number | null {
  const s = v.replace(/\s/g, "").replace(",", ".");
  if (!s || !/^\d+(\.\d{0,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
