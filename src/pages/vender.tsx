import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowDownUp, Banknote, ChevronLeft, ChevronRight, CreditCard, HandCoins, Info, Landmark, Minus, Plus,
  Printer, ScanBarcode, Search, Settings2, ShoppingBasket, Trash2, Vault,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CashDialog, ExpenseDialog, Field, PageHeader, ProductThumb, stockTone } from "@/components/pos-common";
import { cn } from "@/lib/utils";
import { METHOD_LABEL, api, debtAccounts, money, num, usePos, type PayMethod, type PosData, type Product, type Sale } from "@/lib/pos-data";

type CartLine = { key: string; productId: string | null; name: string; price: number; qty: number };
type SortKey = "nombre" | "precio-asc" | "precio-desc" | "stock" | "vendidos";
const SORT_LABEL: Record<SortKey, string> = {
  nombre: "Nombre (A-Z)", "precio-asc": "Menor precio", "precio-desc": "Mayor precio", stock: "Más stock", vendidos: "Más vendidos",
};

// La canasta se conserva mientras navegás entre secciones (no se guarda en el navegador)
let savedCart: CartLine[] = [];

export function SellPage() {
  const { data } = usePos();
  const [cart, setCartState] = useState<CartLine[]>(() => savedCart);
  const setCart = (fn: (c: CartLine[]) => CartLine[]) => setCartState((c) => (savedCart = fn(c)));
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("Todos");
  const [sort, setSort] = useState<SortKey>("nombre");
  const [showEmpty, setShowEmpty] = useState(true);
  const [dialog, setDialog] = useState<null | "caja" | "gasto" | "libre" | "cobrar" | "canasta">(null);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);

  const cashOpen = data.cashSessions.some((c) => !c.closedAt);
  const categories = useMemo(() => ["Todos", ...Array.from(new Set(data.products.map((p) => p.category))).sort((a, b) => a.localeCompare(b))], [data.products]);
  const soldUnits = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of data.sales) for (const l of s.lines) if (l.productId) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return m;
  }, [data.sales]);
  const inCart = (id: string) => cart.find((l) => l.productId === id)?.qty ?? 0;

  const q = query.trim().toLowerCase();
  const visible = data.products
    .filter((p) => (cat === "Todos" || p.category === cat) && (showEmpty || p.stock > 0)
      && (!q || p.name.toLowerCase().includes(q) || p.barcode === query.trim()))
    .sort((a, b) => {
      switch (sort) {
        case "precio-asc": return a.price - b.price;
        case "precio-desc": return b.price - a.price;
        case "stock": return b.stock - a.stock;
        case "vendidos": return (soldUnits.get(b.id) ?? 0) - (soldUnits.get(a.id) ?? 0);
        default: return a.name.localeCompare(b.name);
      }
    });

  const addProduct = (p: Product, delta = 1) => {
    setCart((c) => {
      const cur = c.find((l) => l.productId === p.id);
      const qty = (cur?.qty ?? 0) + delta;
      if (qty > p.stock) { toast.error(p.stock <= 0 ? `${p.name} no tiene stock` : `Solo hay ${p.stock} de ${p.name}`); return c; }
      if (qty <= 0) return c.filter((l) => l.productId !== p.id);
      if (cur) return c.map((l) => (l.productId === p.id ? { ...l, qty } : l));
      return [...c, { key: p.id, productId: p.id, name: p.name, price: p.price, qty }];
    });
  };
  const changeLine = (line: CartLine, delta: number) => {
    if (line.productId) { const p = data.products.find((x) => x.id === line.productId); if (p) addProduct(p, delta); return; }
    setCart((c) => c.flatMap((l) => (l.key !== line.key ? [l] : l.qty + delta <= 0 ? [] : [{ ...l, qty: l.qty + delta }])));
  };
  const removeLine = (line: CartLine) => setCart((c) => c.filter((l) => l.key !== line.key));

  // Lector de código de barras: escribe rápido y termina con Enter
  const productsRef = useRef(data.products); productsRef.current = data.products;
  const addRef = useRef(addProduct); addRef.current = addProduct;
  useEffect(() => {
    let buf = ""; let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t !== searchRef.current && (t.closest("input, textarea, select, [contenteditable], [role=dialog]"))) return;
      const nowT = performance.now();
      if (nowT - last > 80) buf = "";
      last = nowT;
      if (e.key === "Enter") {
        if (buf.length >= 4) {
          const code = buf; buf = "";
          const p = productsRef.current.find((x) => x.barcode === code);
          if (p) { e.preventDefault(); addRef.current(p); setQuery(""); toast.success(`${p.name} agregado`); }
          else if (t !== searchRef.current) toast.error(`No hay ningún producto con el código ${code}`);
        }
        return;
      }
      if (e.key.length === 1) buf += e.key;
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const onSearchEnter = () => {
    const code = query.trim(); if (!code) return;
    const exact = data.products.find((p) => p.barcode === code);
    const target = exact ?? (visible.length === 1 ? visible[0] : null);
    if (target) { addProduct(target); setQuery(""); }
  };

  const count = cart.reduce((t, l) => t + l.qty, 0);
  const subtotal = cart.reduce((t, l) => t + l.qty * l.price, 0);

  const scrollChips = (dir: number) => chipsRef.current?.scrollBy({ left: dir * 240, behavior: "smooth" });

  const cartPanel = (
    <CartPanel cart={cart} products={data.products} count={count} subtotal={subtotal}
      onChange={changeLine} onRemove={removeLine} onClear={() => setCart(() => [])}
      onContinue={() => setDialog("cobrar")} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Nueva venta">
        <Button className="bg-slate-900 text-white hover:bg-slate-800" onClick={() => setDialog("caja")}>
          <Vault aria-hidden="true" />{cashOpen ? "Cerrar caja" : "Abrir caja"}
        </Button>
        <Button variant="outline" className="border-green-700 bg-green-50 text-green-900 hover:bg-green-100" onClick={() => setDialog("libre")}>Nueva venta libre</Button>
        <Button variant="outline" className="border-red-700 bg-red-50 text-red-900 hover:bg-red-100" onClick={() => setDialog("gasto")}>Nuevo gasto</Button>
      </PageHeader>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_360px] xl:grid-cols-[1fr_400px]">
        <section aria-label="Catálogo" className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4 pb-24 lg:px-6 lg:pb-6">
          <div className="flex gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="icon" className="size-10 shrink-0 bg-slate-900 text-white hover:bg-slate-800" aria-label={`Ordenar: ${SORT_LABEL[sort]}`}><ArrowDownUp /></Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-56 p-1">
                <p className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">Ordenar por</p>
                {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                  <button key={k} type="button" onClick={() => setSort(k)} aria-pressed={sort === k}
                    className={cn("block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring", sort === k && "bg-primary/40 font-semibold")}>
                    {SORT_LABEL[k]}
                  </button>
                ))}
              </PopoverContent>
            </Popover>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" aria-hidden="true" />
              <Input ref={searchRef} aria-label="Buscar productos o escanear código" placeholder="Buscar productos o escanear código"
                value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") onSearchEnter(); }}
                className="h-10 rounded-lg bg-card pl-9" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="icon" variant="outline" className="size-9 shrink-0" aria-label="Opciones de la grilla"><Settings2 /></Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-slate-900" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
                  Mostrar productos sin stock
                </label>
              </PopoverContent>
            </Popover>
            <div ref={chipsRef} role="group" aria-label="Categorías" className="no-scrollbar flex flex-1 gap-2 overflow-x-auto">
              {categories.map((c) => (
                <button key={c} type="button" onClick={() => setCat(c)} aria-pressed={cat === c}
                  className={cn("h-9 shrink-0 rounded-md border px-3 text-xs font-medium uppercase transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                    cat === c ? "border-primary bg-primary text-primary-foreground normal-case hover:bg-primary" : "bg-card")}>
                  {c}
                </button>
              ))}
            </div>
            <Button size="icon" variant="outline" className="hidden size-9 shrink-0 sm:inline-flex" aria-label="Ver categorías anteriores" onClick={() => scrollChips(-1)}><ChevronLeft /></Button>
            <Button size="icon" variant="outline" className="hidden size-9 shrink-0 sm:inline-flex" aria-label="Ver más categorías" onClick={() => scrollChips(1)}><ChevronRight /></Button>
          </div>

          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6" aria-label="Productos">
            {visible.map((p) => {
              const tone = stockTone(p);
              const qty = inCart(p.id);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => addProduct(p)} disabled={p.stock - qty <= 0}
                    aria-label={`Agregar ${p.name}, ${money(p.price)}, ${p.stock} disponibles${qty ? `, ${qty} en la canasta` : ""}`}
                    className={cn("relative flex h-full w-full flex-col items-center gap-2 rounded-xl border bg-card p-3 text-center shadow-xs transition hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60",
                      qty > 0 && "border-primary ring-2 ring-primary")}>
                    {tone.alert && <Info className="absolute left-2 top-2 size-4 text-red-600" aria-hidden="true" />}
                    {qty > 0 && <span className="absolute right-2 top-2 rounded-full bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">{qty}</span>}
                    <ProductThumb product={p} className="aspect-square w-full max-w-28" />
                    <span className="text-base font-semibold tabular-nums">{money(p.price)}</span>
                    <span className="line-clamp-2 min-h-10 text-sm uppercase leading-5">{p.name}</span>
                    <span className={cn("mt-auto rounded-full px-2 py-0.5 text-xs font-semibold", tone.badge)}>{p.stock} disponibles</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!visible.length && (
            <p className="py-12 text-center text-sm">{data.products.length ? "No hay productos que coincidan." : "Todavía no cargaste productos. Andá a Inventario para agregarlos."}</p>
          )}
        </section>

        <aside aria-label="Canasta" className="hidden min-h-0 border-l bg-card lg:flex">{cartPanel}</aside>
      </div>

      {/* Celular / tablet: barra inferior con la canasta */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-card p-3 lg:hidden">
        <Button size="lg" className="w-full justify-between" disabled={!count} onClick={() => setDialog("canasta")}>
          <span className="flex items-center gap-2"><ShoppingBasket aria-hidden="true" />Ver canasta ({count})</span>
          <span className="tabular-nums">{money(subtotal)}</span>
        </Button>
      </div>
      <Dialog open={dialog === "canasta"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="flex h-[85dvh] flex-col p-0">
          <DialogHeader className="sr-only"><DialogTitle>Canasta</DialogTitle></DialogHeader>
          {cartPanel}
        </DialogContent>
      </Dialog>

      <CashDialog open={dialog === "caja"} onClose={() => setDialog(null)} />
      <ExpenseDialog open={dialog === "gasto"} onClose={() => setDialog(null)} />
      <FreeSaleDialog open={dialog === "libre"} onClose={() => setDialog(null)}
        onAdd={(name, price) => setCart((c) => [...c, { key: `libre-${Date.now()}`, productId: null, name, price, qty: 1 }])} />
      <CheckoutDialog open={dialog === "cobrar"} cart={cart} subtotal={subtotal} data={data}
        onClose={() => setDialog(null)}
        onDone={(sale) => { setCart(() => []); setDialog(null); setReceipt(sale); }} />
      <ReceiptDialog sale={receipt} businessName={data.settings.businessName} onClose={() => setReceipt(null)} />
    </div>
  );
}

/* ---------- Canasta ---------- */
function CartPanel({ cart, products, count, subtotal, onChange, onRemove, onClear, onContinue }: {
  cart: CartLine[]; products: Product[]; count: number; subtotal: number;
  onChange: (l: CartLine, d: number) => void; onRemove: (l: CartLine) => void; onClear: () => void; onContinue: () => void;
}) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col">
      <div className="flex items-center justify-between px-5 py-4">
        <h2 className="text-base font-semibold">Productos</h2>
        <button type="button" onClick={onClear} disabled={!cart.length} className="text-sm font-semibold underline underline-offset-4 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-ring">Vaciar canasta</button>
      </div>
      {cart.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <span className="flex size-28 items-center justify-center rounded-full bg-violet-100" aria-hidden="true"><ScanBarcode className="size-14 text-violet-700" /></span>
          <p className="text-lg font-bold leading-snug">Agregá productos rápidamente usando tu lector de código de barras</p>
          <p className="text-sm text-muted-foreground">O tocá un producto de la grilla para sumarlo a la canasta.</p>
        </div>
      ) : (
        <ul className="flex-1 divide-y overflow-y-auto px-5" aria-label="Productos en la canasta">
          {cart.map((l) => {
            const p = l.productId ? byId.get(l.productId) : undefined;
            return (
              <li key={l.key} className="flex items-center gap-3 py-3">
                {p ? <ProductThumb product={p} className="size-12 shrink-0" />
                  : <span className="flex size-12 shrink-0 items-center justify-center rounded-md bg-green-100 text-xs font-semibold text-green-900" aria-hidden="true">Libre</span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{l.name}</span>
                  <span className="block text-xs tabular-nums text-muted-foreground">{money(l.price)} c/u</span>
                  <span className="mt-1 flex items-center gap-1">
                    <Button size="icon-xs" variant="outline" aria-label={`Quitar uno de ${l.name}`} onClick={() => onChange(l, -1)}><Minus /></Button>
                    <span className="w-7 text-center text-sm tabular-nums" aria-label={`Cantidad ${l.qty}`}>{l.qty}</span>
                    <Button size="icon-xs" variant="outline" aria-label={`Sumar uno de ${l.name}`} onClick={() => onChange(l, 1)}><Plus /></Button>
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="text-sm font-semibold tabular-nums">{money(l.price * l.qty)}</span>
                  <Button size="icon-xs" variant="ghost" aria-label={`Sacar ${l.name} de la canasta`} onClick={() => onRemove(l)}><Trash2 /></Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="border-t p-4">
        <Button size="lg" disabled={!count} onClick={onContinue}
          className={cn("h-12 w-full justify-between rounded-lg text-base", !count && "bg-slate-100 text-slate-500 opacity-100")}>
          <span className="flex items-center gap-3"><span className="tabular-nums">{count}</span>Continuar</span>
          <span className="flex items-center gap-1 tabular-nums">{money(subtotal)}<ChevronRight aria-hidden="true" /></span>
        </Button>
      </div>
    </div>
  );
}

/* ---------- Venta libre ---------- */
function FreeSaleDialog({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (name: string, price: number) => void }) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const add = () => {
    const n = num(amount);
    if (!Number.isFinite(n) || n <= 0) return setError("Ingresá un monto mayor a 0.");
    onAdd(name.trim() || "Venta libre", n);
    setName(""); setAmount(""); setError(""); onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nueva venta libre</DialogTitle><DialogDescription>Para cobrar algo que no está en el inventario. No descuenta stock.</DialogDescription></DialogHeader>
        <Field id="vl-monto" label="Monto"><Input id="vl-monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$" autoFocus onKeyDown={(e) => e.key === "Enter" && add()} /></Field>
        <Field id="vl-desc" label="Descripción (opcional)"><Input id="vl-desc" value={name} onChange={(e) => setName(e.target.value)} placeholder="Venta libre" onKeyDown={(e) => e.key === "Enter" && add()} /></Field>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button className="bg-green-700 text-white hover:bg-green-800" onClick={add}>Agregar a la canasta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Cobrar ---------- */
const METHOD_ICON: Record<PayMethod, typeof Banknote> = { efectivo: Banknote, transferencia: Landmark, tarjeta: CreditCard, fiado: HandCoins };

function CheckoutDialog({ open, cart, subtotal, data, onClose, onDone }: {
  open: boolean; cart: CartLine[]; subtotal: number; data: PosData; onClose: () => void; onDone: (s: Sale) => void;
}) {
  const { act } = usePos();
  const [method, setMethod] = useState<PayMethod>("efectivo");
  const [discount, setDiscount] = useState("");
  const [received, setReceived] = useState("");
  const [customer, setCustomer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pct = Math.min(Math.max(num(discount) || 0, 0), 100);
  const total = Math.round(subtotal * (1 - pct / 100));
  const change = method === "efectivo" && received.trim() ? num(received) - total : NaN;
  const debts = debtAccounts(data);
  const debt = customer.trim() ? debts.get(customer.trim().toLowerCase()) : undefined;

  const confirm = async () => {
    if (method === "fiado" && !customer.trim()) return setError("Para vender fiado indicá el cliente.");
    setBusy(true); setError("");
    let result: { id: string; number: number; total: number } | null = null;
    const ok = await act(async () => {
      result = await api.createSale({
        lines: cart.map((l) => (l.productId ? { productId: l.productId, qty: l.qty } : { productId: null, name: l.name, price: l.price, qty: l.qty })),
        discountPct: pct, method, customer: customer.trim() || undefined,
      });
    }, `Venta registrada · ${money(total)}`);
    setBusy(false);
    if (!ok || !result) return;
    const r = result as { id: string; number: number; total: number };
    onDone({
      id: r.id, number: r.number, at: Date.now(), discountPct: pct, total: r.total, method, customer: customer.trim() || undefined,
      lines: cart.map((l) => ({ productId: l.productId, name: l.name, qty: l.qty, price: l.price, cost: 0 })),
    });
    setDiscount(""); setReceived(""); setCustomer(""); setMethod("efectivo");
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Cobrar venta</DialogTitle><DialogDescription>{cart.reduce((t, l) => t + l.qty, 0)} productos en la canasta</DialogDescription></DialogHeader>
        <div className="rounded-xl bg-primary/25 p-4 text-center">
          <p className="text-sm">Total a cobrar</p>
          <p className="text-3xl font-bold tabular-nums">{money(total)}</p>
          {pct > 0 && <p className="text-xs">Subtotal {money(subtotal)} · descuento {pct}%</p>}
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Forma de pago</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => {
              const Icon = METHOD_ICON[m];
              return (
                <button key={m} type="button" onClick={() => setMethod(m)} aria-pressed={method === m}
                  className={cn("flex items-center gap-2 rounded-lg border p-3 text-sm font-medium transition hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                    method === m && "border-slate-900 bg-primary/30 ring-1 ring-slate-900")}>
                  <Icon className="size-4" aria-hidden="true" />{METHOD_LABEL[m]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field id="c-desc" label="Descuento %"><Input id="c-desc" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" /></Field>
          {method === "efectivo" && <Field id="c-paga" label="Paga con"><Input id="c-paga" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="$" /></Field>}
        </div>
        {Number.isFinite(change) && (
          <p className={cn("rounded-lg p-2 text-center text-base font-semibold tabular-nums", change < 0 ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800")}>
            {change < 0 ? `Faltan ${money(-change)}` : `Vuelto: ${money(change)}`}
          </p>
        )}
        <Field id="c-cliente" label={method === "fiado" ? "Cliente" : "Cliente (opcional)"}>
          <Input id="c-cliente" list="lista-clientes" value={customer} onChange={(e) => setCustomer(e.target.value)} autoComplete="off" />
        </Field>
        <datalist id="lista-clientes">{data.customers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
        {method === "fiado" && debt && debt.owed - debt.paid > 0 && (
          <p className="text-sm text-amber-900">{debt.name} ya debe {money(debt.owed - debt.paid)}.</p>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Volver</Button>
          <Button size="lg" disabled={busy || !cart.length} onClick={() => void confirm()}>Confirmar venta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Comprobante ---------- */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function printTicket(sale: Sale, businessName: string) {
  const subtotal = sale.lines.reduce((t, l) => t + l.qty * l.price, 0);
  const rows = sale.lines.map((l) => `<tr><td>${l.qty} × ${esc(l.name)}</td><td class="r">${money(l.qty * l.price)}</td></tr>`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Venta ${sale.number}</title><style>
    body{font-family:system-ui,sans-serif;font-size:12px;width:72mm;margin:0 auto;padding:8px}
    h1{font-size:15px;text-align:center;margin:0 0 4px}p{margin:2px 0;text-align:center}
    table{width:100%;border-collapse:collapse;margin:8px 0}td{padding:2px 0;vertical-align:top}.r{text-align:right;white-space:nowrap}
    .t{border-top:1px dashed #000;font-weight:bold;font-size:14px}small{display:block;text-align:center;margin-top:8px}
  </style></head><body>
    <h1>${esc(businessName)}</h1><p>Comprobante de venta N° ${sale.number}</p>
    <p>${new Date(sale.at).toLocaleString("es-AR")}</p>
    <table>${rows}
      ${sale.discountPct ? `<tr><td>Descuento ${sale.discountPct}%</td><td class="r">−${money(subtotal - sale.total)}</td></tr>` : ""}
      <tr class="t"><td>TOTAL</td><td class="r">${money(sale.total)}</td></tr></table>
    <p>Pago: ${METHOD_LABEL[sale.method]}${sale.customer ? ` · ${esc(sale.customer)}` : ""}</p>
    <small>Documento no válido como factura</small></body></html>`;
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open(); doc.write(html); doc.close();
  setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1000); }, 100);
}

function ReceiptDialog({ sale, businessName, onClose }: { sale: Sale | null; businessName: string; onClose: () => void }) {
  return (
    <Dialog open={!!sale} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>¡Venta registrada!</DialogTitle><DialogDescription>Venta N° {sale?.number} · {sale && METHOD_LABEL[sale.method]}{sale?.customer ? ` · ${sale.customer}` : ""}</DialogDescription></DialogHeader>
        {sale && (
          <>
            <ul className="divide-y rounded-lg border text-sm">
              {sale.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-2 px-3 py-2"><span>{l.qty} × {l.name}</span><span className="tabular-nums">{money(l.qty * l.price)}</span></li>
              ))}
            </ul>
            <p className="flex justify-between text-lg font-bold"><span>Total</span><span className="tabular-nums">{money(sale.total)}</span></p>
          </>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => sale && printTicket(sale, businessName)}><Printer aria-hidden="true" />Imprimir comprobante</Button>
          <Button onClick={onClose}>Nueva venta</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
