"use client";

import { useQueryClient } from "@tanstack/react-query";
import { productsKey } from "./catalog";

export type OrderStatus = "DRAFT" | "SENT" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CANCELLED";

export interface SupplierRow {
  id: string;
  name: string;
  bin: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  /** > 0 — мы должны поставщику, < 0 — аванс у поставщика. */
  balance: number;
  openOrders: number;
  lastOrderAt: string | null;
}

export interface SupplierDetail extends Omit<SupplierRow, "openOrders" | "lastOrderAt"> {
  address: string | null;
  iban: string | null;
  note: string | null;
  orders: { id: string; number: string; status: OrderStatus; statusLabel: string; total: number; paidAmount: number; createdAt: string }[];
  payments: { id: string; amount: number; at: string; comment: string | null; account: string }[];
  receipts: { id: string; number: string; total: number; at: string; order: string | null }[];
}

export interface OrderRow {
  id: string;
  number: string;
  status: OrderStatus;
  statusLabel: string;
  total: number;
  paidAmount: number;
  expectedAt: string | null;
  createdAt: string;
  supplier: { id: string; name: string };
  positions: number;
  progress: number;
}

export interface OrderDetail {
  id: string;
  number: string;
  status: OrderStatus;
  statusLabel: string;
  total: number;
  paidAmount: number;
  receivedAmount: number;
  expectedAt: string | null;
  comment: string | null;
  createdAt: string;
  author: string | null;
  supplier: { id: string; name: string; phone: string | null; email: string | null; balance: number };
  warehouse: { id: string; name: string };
  items: { id: string; variantId: string; name: string; sku: string; barcode: string; unit: string; quantity: number; receivedQty: number; unitCost: number; total: number }[];
  receipts: { id: string; number: string; total: number; at: string }[];
}

export interface MoneyAccount {
  id: string;
  name: string;
  type: "CASH" | "BANK" | "CARD" | "EWALLET";
  balance: number;
}

export const STATUS_TONE: Record<OrderStatus, "neutral" | "info" | "warn" | "ok"> = { DRAFT: "neutral", SENT: "info", PARTIALLY_RECEIVED: "warn", RECEIVED: "ok", CANCELLED: "neutral" };

export const purchasingKey = ["purchasing"] as const;

/** После любых изменений в закупках обновляем и склад: приёмка меняет остатки. */
export function useAfterPurchasing() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: purchasingKey });
    void qc.invalidateQueries({ queryKey: productsKey });
    void qc.invalidateQueries({ queryKey: ["stock", "documents"] });
  };
}
