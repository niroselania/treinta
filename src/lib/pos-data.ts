import { createContext, useCallback, useContext, useEffect, useState } from "react";

export type PayMethod = "efectivo" | "transferencia" | "tarjeta" | "fiado";

export interface Product {
  id: string; name: string; category: string; price: number; cost: number;
  stock: number; minStock: number; barcode: string; imageVer: number;
}
export interface SaleLine { productId: string | null; name: string; qty: number; price: number; cost: number }
export interface Sale {
  id: string; number: number; at: number; lines: SaleLine[]; discountPct: number;
  total: number; method: PayMethod; customer?: string;
}
export interface Expense { id: string; at: number; concept: string; category: string; amount: number; supplier?: string }
export interface DebtPayment { id: string; at: number; customer: string; amount: number }
export interface CashSession { id: string; openedAt: number; opening: number; closedAt?: number; expected?: number; counted?: number; note?: string }
export interface Contact { id: string; name: string; phone: string; notes: string }
export interface Settings { businessName: string; ownerName: string }

export interface PosData {
  settings: Settings; products: Product[]; sales: Sale[]; expenses: Expense[]; payments: DebtPayment[];
  cashSessions: CashSession[]; customers: Contact[]; suppliers: Contact[];
}

export const METHOD_LABEL: Record<PayMethod, string> = {
  efectivo: "Efectivo", transferencia: "Transferencia", tarjeta: "Tarjeta", fiado: "Fiado",
};
export const EXPENSE_CATEGORIES = ["Mercadería", "Servicios", "Alquiler", "Sueldos", "Impuestos", "Transporte", "Otros"];

export const money = (n: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n);
export const isSameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();
export const num = (v: string) => { const n = Number(v.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
export const hhmm = (t: number) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
export const imageUrl = (p: Pick<Product, "id" | "imageVer">) => (p.imageVer ? `api/products/${p.id}/image?v=${p.imageVer}` : null);

/** Saldo de fiado por cliente (nombre en minúsculas → datos). */
export function debtAccounts(data: PosData) {
  const m = new Map<string, { name: string; owed: number; paid: number; last: number }>();
  const get = (name: string) => {
    const k = name.toLowerCase();
    if (!m.has(k)) m.set(k, { name, owed: 0, paid: 0, last: 0 });
    return m.get(k)!;
  };
  for (const s of data.sales) if (s.method === "fiado" && s.customer) { const a = get(s.customer); a.owed += s.total; a.last = Math.max(a.last, s.at); }
  for (const p of data.payments) { const a = get(p.customer); a.paid += p.amount; a.last = Math.max(a.last, p.at); }
  return m;
}

/* ---------- API ---------- */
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

export type ProductInput = Omit<Product, "id" | "imageVer">;
export type ContactInput = Omit<Contact, "id">;
export type CartLineInput = { productId: string; qty: number } | { productId: null; name: string; price: number; qty: number };

export const api = {
  load: () => request<PosData>("GET", "api/data"),
  saveSettings: (s: Settings) => request("PUT", "api/settings", s),
  createProduct: (p: ProductInput) => request<{ id: string }>("POST", "api/products", p),
  updateProduct: (id: string, p: ProductInput) => request<{ id: string }>("PUT", `api/products/${id}`, p),
  deleteProduct: (id: string) => request("DELETE", `api/products/${id}`),
  stockEntry: (id: string, qty: number, cost?: number) => request("POST", `api/products/${id}/entry`, { qty, cost }),
  setImage: (id: string, data: string) => request("PUT", `api/products/${id}/image`, { data }),
  removeImage: (id: string) => request("DELETE", `api/products/${id}/image`),
  createSale: (s: { lines: CartLineInput[]; discountPct: number; method: PayMethod; customer?: string }) =>
    request<{ id: string; number: number; total: number }>("POST", "api/sales", s),
  deleteSale: (id: string) => request("DELETE", `api/sales/${id}`),
  createExpense: (e: { concept: string; category: string; amount: number; supplier?: string }) => request("POST", "api/expenses", e),
  deleteExpense: (id: string) => request("DELETE", `api/expenses/${id}`),
  createPayment: (p: { customer: string; amount: number }) => request("POST", "api/payments", p),
  deletePayment: (id: string) => request("DELETE", `api/payments/${id}`),
  openCash: (opening: number) => request("POST", "api/cash/open", { opening }),
  closeCash: (counted: number, note?: string) => request<{ expected: number; counted: number; diff: number }>("POST", "api/cash/close", { counted, note }),
  createCustomer: (c: ContactInput) => request("POST", "api/customers", c),
  updateCustomer: (id: string, c: ContactInput) => request("PUT", `api/customers/${id}`, c),
  deleteCustomer: (id: string) => request("DELETE", `api/customers/${id}`),
  createSupplier: (c: ContactInput) => request("POST", "api/suppliers", c),
  updateSupplier: (id: string, c: ContactInput) => request("PUT", `api/suppliers/${id}`, c),
  deleteSupplier: (id: string) => request("DELETE", `api/suppliers/${id}`),
};

/** Reduce una foto a 480 px y la convierte a JPEG antes de subirla. */
export function resizeImage(file: File, max = 480): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("No se pudo procesar la imagen"));
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("El archivo no es una imagen válida")); };
    img.src = url;
  });
}

/* ---------- estado compartido ---------- */
const EMPTY: PosData = {
  settings: { businessName: "Mi negocio", ownerName: "" }, products: [], sales: [], expenses: [], payments: [],
  cashSessions: [], customers: [], suppliers: [],
};
const REFRESH_MS = 15000;
export type LoadStatus = "loading" | "ready" | "error";
export type Act = (fn: () => Promise<unknown>, successMsg?: string) => Promise<boolean>;

export function usePosDataSource(notify: { ok: (m: string) => void; error: (m: string) => void }) {
  const [data, setData] = useState<PosData>(EMPTY);
  const [status, setStatus] = useState<LoadStatus>("loading");

  const reload = useCallback(async () => {
    try { setData(await api.load()); setStatus("ready"); }
    catch { setStatus((s) => (s === "ready" ? "ready" : "error")); }
  }, []);

  useEffect(() => {
    void reload();
    const t = window.setInterval(() => { if (!document.hidden) void reload(); }, REFRESH_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(t); window.removeEventListener("focus", onFocus); };
  }, [reload]);

  const act: Act = useCallback(async (fn, successMsg) => {
    try { await fn(); if (successMsg) notify.ok(successMsg); await reload(); return true; }
    catch (e) { notify.error(e instanceof Error ? e.message : "No se pudo guardar el cambio"); await reload(); return false; }
  }, [notify, reload]);

  return { data, status, reload, act };
}

export type PosStore = ReturnType<typeof usePosDataSource>;
export const PosContext = createContext<PosStore | null>(null);
export function usePos(): PosStore {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error("usePos fuera de PosContext");
  return ctx;
}

export const periodStartMonth = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(1); return d.getTime(); };
