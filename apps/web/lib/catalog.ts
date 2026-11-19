"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "./api";
import { useDemo } from "./demo";
import { PRODUCTS, STORE, type Product } from "./mock";
import { useSession } from "./session";

export interface ApiProduct {
  id: string;
  productId: string;
  name: string;
  sku: string;
  barcode: string;
  ntin: string | null;
  category: string;
  unit: string;
  price: number;
  cost: number | null;
  stock: number;
  min: number;
}

export interface CatalogItem {
  name: string;
  nameKk: string | null;
  gtin: string | null;
  ntin: string | null;
  unit: string | null;
  source: string;
}

export type StoreInfo = typeof STORE;

export const productsKey = ["products"] as const;

/**
 * Товары и сведения о магазине для склада и кассы.
 * В демо-режиме — выдуманный магазин, иначе — номенклатура компании из API.
 */
export function useStoreData() {
  const { demo } = useDemo();
  const { me } = useSession();
  const products = useQuery({ queryKey: productsKey, queryFn: () => api<ApiProduct[]>("/products"), enabled: !demo });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<{ isVatPayer: boolean; vatRateBp: number }>("/organization"), enabled: !demo });

  return useMemo(() => {
    if (demo) return { demo, products: PRODUCTS, store: STORE, isLoading: false, error: null as unknown, refetch: () => {} };
    const list: Product[] = (products.data ?? []).map((p) => ({ ...p, cost: p.cost ?? 0 }));
    const store: StoreInfo = {
      org: me?.organization?.name ?? "",
      branch: "Основной",
      register: "Касса 1",
      shift: 1,
      shiftOpenedAt: new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }),
      cashier: me?.user.fullName || me?.user.email || "",
      plan: "",
      vatRateBp: org.data?.isVatPayer ? org.data.vatRateBp : 0,
    };
    return { demo, products: list, store, isLoading: products.isLoading, error: products.error as unknown, refetch: () => void products.refetch() };
  }, [demo, products.data, products.isLoading, products.error, products, org.data, me]);
}
