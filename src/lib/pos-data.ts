import { useCallback, useEffect, useState } from "react";

export type PayMethod = "efectivo" | "transferencia" | "tarjeta" | "fiado";

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  minStock: number;
}

export interface SaleLine {
  productId: string;
  name: string;
  qty: number;
  price: number;
}

export interface Sale {
  id: string;
  at: number;
  lines: SaleLine[];
  discountPct: number;
  total: number;
  method: PayMethod;
  customer?: string;
}

export interface Expense {
  id: string;
  at: number;
  concept: string;
  category: string;
  amount: number;
}

export interface DebtPayment {
  id: string;
  at: number;
  customer: string;
  amount: number;
}

export interface PosData {
  products: Product[];
  sales: Sale[];
  expenses: Expense[];
  payments: DebtPayment[];
}

export const METHOD_LABEL: Record<PayMethod, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  fiado: "Fiado",
};

export const EXPENSE_CATEGORIES = ["Proveedores", "Servicios", "Alquiler", "Sueldos", "Otros"];

export const money = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);

export const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/* ---------- Acceso a la API (base de datos en el servidor) ---------- */

async function request<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || `Error ${res.status}`);
  return json as T;
}

export type ProductInput = Omit<Product, "id">;

export const api = {
  load: () => request<PosData>("GET", "api/data"),
  createProduct: (p: ProductInput) => request("POST", "api/products", p),
  updateProduct: (id: string, p: ProductInput) => request("PUT", `api/products/${id}`, p),
  deleteProduct: (id: string) => request("DELETE", `api/products/${id}`),
  stockEntry: (id: string, qty: number) => request("POST", `api/products/${id}/entry`, { qty }),
  createSale: (s: { lines: { productId: string; qty: number }[]; discountPct: number; method: PayMethod; customer?: string }) =>
    request<{ id: string; total: number }>("POST", "api/sales", s),
  deleteSale: (id: string) => request("DELETE", `api/sales/${id}`),
  createExpense: (e: { concept: string; category: string; amount: number }) => request("POST", "api/expenses", e),
  deleteExpense: (id: string) => request("DELETE", `api/expenses/${id}`),
  createPayment: (p: { customer: string; amount: number }) => request("POST", "api/payments", p),
  deletePayment: (id: string) => request("DELETE", `api/payments/${id}`),
};

const EMPTY: PosData = { products: [], sales: [], expenses: [], payments: [] };
const REFRESH_MS = 15000;

export type LoadStatus = "loading" | "ready" | "error";

/** Ejecuta una acción en el servidor, avisa el resultado y vuelve a leer los datos. */
export type Act = (fn: () => Promise<unknown>, successMsg?: string) => Promise<boolean>;

export function usePosData(notify: { ok: (m: string) => void; error: (m: string) => void }) {
  const [data, setData] = useState<PosData>(EMPTY);
  const [status, setStatus] = useState<LoadStatus>("loading");

  const reload = useCallback(async () => {
    try {
      setData(await api.load());
      setStatus("ready");
    } catch {
      setStatus((s) => (s === "ready" ? "ready" : "error"));
    }
  }, []);

  useEffect(() => {
    void reload();
    const t = window.setInterval(() => { if (!document.hidden) void reload(); }, REFRESH_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [reload]);

  const act: Act = useCallback(async (fn, successMsg) => {
    try {
      await fn();
      if (successMsg) notify.ok(successMsg);
      await reload();
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "No se pudo guardar el cambio");
      await reload();
      return false;
    }
  }, [notify, reload]);

  return { data, status, reload, act };
}
