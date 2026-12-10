import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Banknote, Minus, RefreshCw, PackagePlus, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import {
  EXPENSE_CATEGORIES, METHOD_LABEL, api, isSameDay, money, usePosData,
  type Act, type PayMethod, type PosData, type Product,
} from "@/lib/pos-data";

const NOTIFY = { ok: (m: string) => toast.success(m), error: (m: string) => toast.error(m) };

const CATEGORY_DOT: Record<string, string> = {
  "Almacén": "bg-amber-700", "Lácteos": "bg-sky-700", "Bebidas": "bg-red-700",
  "Golosinas": "bg-fuchsia-700", "Limpieza": "bg-teal-700",
};
const dot = (c: string) => CATEGORY_DOT[c] ?? "bg-slate-600";

function stockTone(p: Product) {
  if (p.stock <= 0) return { label: "Sin stock", badge: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200", bar: "bg-red-700" };
  if (p.stock <= p.minStock) return { label: "Stock bajo", badge: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200", bar: "bg-amber-600" };
  return { label: "OK", badge: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200", bar: "bg-green-700" };
}

const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
const hhmm = (t: number) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });

export function HomePage() {
  const { data, status, reload, act } = usePosData(NOTIFY);
  const [tab, setTab] = useState("vender");
  const lowCount = data.products.filter((p) => p.stock <= p.minStock).length;

  return (
    <div className="mx-auto flex h-full w-full max-w-7xl flex-col gap-4 px-4 py-4">
      {status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-red-700 bg-red-50 p-3 text-sm text-red-950 dark:bg-red-950 dark:text-red-100">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          No se pudo conectar con el servidor.
          <Button size="sm" variant="outline" onClick={() => void reload()}><RefreshCw aria-hidden="true" />Reintentar</Button>
        </div>
      )}
      {status === "loading" && <p role="status" className="py-10 text-center text-sm">Cargando datos…</p>}
      {status !== "loading" && <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList aria-label="Secciones">
            <TabsTrigger value="vender">Vender</TabsTrigger>
            <TabsTrigger value="inventario">
              Inventario
              {lowCount > 0 && <span className="rounded-full bg-amber-100 px-1.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">{lowCount} bajos</span>}
            </TabsTrigger>
            <TabsTrigger value="caja">Caja y gastos</TabsTrigger>
            <TabsTrigger value="fiados">Fiados</TabsTrigger>
          </TabsList>
        </div>
        <section id="area-trabajo" tabIndex={-1} className="outline-none">
          <TabsContent value="vender"><SellView data={data} act={act} /></TabsContent>
          <TabsContent value="inventario"><InventoryView data={data} act={act} /></TabsContent>
          <TabsContent value="caja"><CashView data={data} act={act} /></TabsContent>
          <TabsContent value="fiados"><DebtsView data={data} act={act} /></TabsContent>
        </section>
      </Tabs>}
    </div>
  );
}

/* ---------------- Vender ---------------- */

function SellView({ data, act }: { data: PosData; act: Act }) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("Todas");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [discount, setDiscount] = useState("");
  const [method, setMethod] = useState<PayMethod>("efectivo");
  const [customer, setCustomer] = useState("");
  const [received, setReceived] = useState("");

  const categories = useMemo(() => ["Todas", ...Array.from(new Set(data.products.map((p) => p.category)))], [data.products]);
  const visible = data.products.filter((p) =>
    (cat === "Todas" || p.category === cat) && p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const byId = new Map(data.products.map((p) => [p.id, p]));
  const lines = Object.entries(cart).map(([id, qty]) => ({ p: byId.get(id), qty })).filter((l): l is { p: Product; qty: number } => !!l.p);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.p.price, 0);
  const pct = Math.min(Math.max(num(discount) || 0, 0), 100);
  const total = Math.round(subtotal * (1 - pct / 100));
  const change = method === "efectivo" && received ? num(received) - total : NaN;
  const customers = Array.from(new Set(data.sales.filter((s) => s.customer).map((s) => s.customer as string)));

  const add = (p: Product, delta: number) => {
    setCart((c) => {
      const q = (c[p.id] ?? 0) + delta;
      if (q > p.stock) { toast.error(`No hay más stock de ${p.name}`); return c; }
      const next = { ...c };
      if (q <= 0) delete next[p.id]; else next[p.id] = q;
      return next;
    });
  };

  const [busy, setBusy] = useState(false);
  const checkout = async () => {
    if (busy) return;
    if (!lines.length) return;
    if (method === "fiado" && !customer.trim()) { toast.error("Indicá el nombre del cliente para el fiado"); return; }
    const short = lines.find((l) => l.qty > l.p.stock);
    if (short) { toast.error(`Stock insuficiente de ${short.p.name}`); return; }
    setBusy(true);
    const ok = await act(
      () => api.createSale({
        lines: lines.map((l) => ({ productId: l.p.id, qty: l.qty })),
        discountPct: pct, method, customer: method === "fiado" ? customer.trim() : undefined,
      }),
      `Venta registrada · ${money(total)}`,
    );
    setBusy(false);
    if (!ok) return;
    setCart({}); setDiscount(""); setCustomer(""); setReceived(""); setMethod("efectivo");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Buscar producto" placeholder="Buscar producto" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
          </div>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Categoría">
            {categories.map((c) => (
              <Button key={c} size="sm" variant={cat === c ? "default" : "outline"} aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</Button>
            ))}
          </div>
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4" aria-label="Productos">
          {visible.map((p) => {
            const tone = stockTone(p);
            const inCart = cart[p.id] ?? 0;
            const fill = Math.min(p.stock / Math.max(p.minStock * 3, 1), 1);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => add(p, 1)}
                  disabled={p.stock - inCart <= 0}
                  aria-label={`Agregar ${p.name}, ${money(p.price)}, stock ${p.stock}${inCart ? `, ${inCart} en el ticket` : ""}`}
                  className={cn("flex h-full w-full flex-col gap-2 rounded-lg border bg-card p-3 text-left transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60",
                    inCart > 0 && "border-primary ring-1 ring-primary")}
                >
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className={cn("size-2 rounded-full", dot(p.category))} aria-hidden="true" />{p.category}
                    {inCart > 0 && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">×{inCart}</span>}
                  </span>
                  <span className="line-clamp-2 min-h-10 text-sm font-medium leading-5">{p.name}</span>
                  <span className="text-base font-semibold tabular-nums">{money(p.price)}</span>
                  <span className="flex items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                      <span className={cn("block h-full rounded-full", tone.bar)} style={{ width: `${fill * 100}%` }} />
                    </span>
                    <span className="text-xs tabular-nums">{p.stock} u.</span>
                  </span>
                  {tone.label !== "OK" && <span className={cn("w-fit rounded px-1.5 text-xs font-medium", tone.badge)}>{tone.label}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {!visible.length && <p className="py-8 text-center text-sm">No hay productos que coincidan.</p>}
      </div>

      <aside aria-labelledby="ticket-title" className="flex h-fit flex-col gap-3 rounded-xl border bg-card p-4 lg:sticky lg:top-18">
        <div className="flex items-center justify-between">
          <h2 id="ticket-title" className="text-base font-semibold">Nueva venta</h2>
          {lines.length > 0 && <Button variant="ghost" size="sm" onClick={() => setCart({})}><X aria-hidden="true" />Vaciar</Button>}
        </div>
        {lines.length === 0 ? (
          <p className="rounded-lg border border-dashed py-6 text-center text-sm">Ticket vacío</p>
        ) : (
          <ul className="flex flex-col divide-y" aria-label="Productos en el ticket">
            {lines.map(({ p, qty }) => (
              <li key={p.id} className="flex items-center gap-2 py-2">
                <span className="flex-1 text-sm">
                  <span className="block font-medium">{p.name}</span>
                  <span className="tabular-nums">{money(p.price)} c/u</span>
                </span>
                <Button size="icon-sm" variant="outline" aria-label={`Quitar uno de ${p.name}`} onClick={() => add(p, -1)}><Minus /></Button>
                <span className="w-6 text-center tabular-nums" aria-label={`Cantidad ${qty}`}>{qty}</span>
                <Button size="icon-sm" variant="outline" aria-label={`Sumar uno de ${p.name}`} onClick={() => add(p, 1)}><Plus /></Button>
                <span className="w-20 text-right text-sm font-medium tabular-nums">{money(p.price * qty)}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="descuento">Descuento %</Label>
            <Input id="descuento" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
          </div>
          {method === "efectivo" && (
            <div className="flex flex-col gap-1">
              <Label htmlFor="recibido">Paga con</Label>
              <Input id="recibido" inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="$" />
            </div>
          )}
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Forma de pago</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => (
              <Button key={m} variant={method === m ? "default" : "outline"} aria-pressed={method === m} onClick={() => setMethod(m)}>{METHOD_LABEL[m]}</Button>
            ))}
          </div>
        </fieldset>
        {method === "fiado" && (
          <div className="flex flex-col gap-1">
            <Label htmlFor="cliente">Cliente</Label>
            <Input id="cliente" list="clientes" value={customer} onChange={(e) => setCustomer(e.target.value)} />
            <datalist id="clientes">{customers.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
        )}
        <dl className="flex flex-col gap-1 border-t pt-3 text-sm">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
          {pct > 0 && <div className="flex justify-between"><dt>Descuento {pct}%</dt><dd className="tabular-nums">−{money(subtotal - total)}</dd></div>}
          <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd className="tabular-nums">{money(total)}</dd></div>
          {Number.isFinite(change) && <div className="flex justify-between"><dt>Vuelto</dt><dd className={cn("tabular-nums font-medium", change < 0 && "text-destructive")}>{change < 0 ? `Faltan ${money(-change)}` : money(change)}</dd></div>}
        </dl>
        <Button size="lg" disabled={!lines.length || busy} onClick={() => void checkout()}><Banknote aria-hidden="true" />Cobrar {money(total)}</Button>
      </aside>
    </div>
  );
}

/* ---------------- Inventario ---------------- */

function InventoryView({ data, act }: { data: PosData; act: Act }) {
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [entry, setEntry] = useState<Product | null>(null);
  const rows = data.products.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()) && (!onlyLow || p.stock <= p.minStock));
  const value = data.products.reduce((s, p) => s + p.stock * p.cost, 0);

  const remove = async (p: Product) => {
    if (!(await confirm({ title: `¿Eliminar ${p.name}?`, description: "Las ventas ya registradas se conservan.", confirmLabel: "Eliminar", destructive: true }))) return;
    await act(() => api.deleteProduct(p.id), "Producto eliminado");
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <Input aria-label="Buscar en inventario" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
        </div>
        <Button variant={onlyLow ? "default" : "outline"} aria-pressed={onlyLow} onClick={() => setOnlyLow((v) => !v)}>Solo stock bajo</Button>
        <Button onClick={() => setEditing("new")}><PackagePlus aria-hidden="true" />Nuevo producto</Button>
      </div>
      <p className="text-sm">{data.products.length} productos · Inventario valorizado al costo: <span className="font-semibold tabular-nums">{money(value)}</span></p>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Producto</TableHead>
              <TableHead scope="col">Categoría</TableHead>
              <TableHead scope="col" className="text-right">Costo</TableHead>
              <TableHead scope="col" className="text-right">Precio</TableHead>
              <TableHead scope="col" className="text-right">Margen</TableHead>
              <TableHead scope="col" className="text-right">Stock</TableHead>
              <TableHead scope="col">Estado</TableHead>
              <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => {
              const tone = stockTone(p);
              return (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell><span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", dot(p.category))} aria-hidden="true" />{p.category}</span></TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(p.price - p.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.stock} <span className="text-xs">/ mín. {p.minStock}</span></TableCell>
                  <TableCell><Badge className={cn("border-0", tone.badge)}>{tone.label === "OK" ? "Disponible" : tone.label}</Badge></TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" onClick={() => setEntry(p)}>Entrada</Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>Editar</Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${p.name}`} onClick={() => remove(p)}><Trash2 /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length && <TableRow><TableCell colSpan={8} className="py-8 text-center">Sin productos para mostrar</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      {editing && <ProductDialog product={editing === "new" ? null : editing} categories={Array.from(new Set(data.products.map((p) => p.category)))} onClose={() => setEditing(null)} act={act} />}
      {entry && <EntryDialog product={entry} onClose={() => setEntry(null)} act={act} />}
    </div>
  );
}

function ProductDialog({ product, categories, onClose, act }: { product: Product | null; categories: string[]; onClose: () => void; act: Act }) {
  const [f, setF] = useState({
    name: product?.name ?? "", category: product?.category ?? "", cost: String(product?.cost ?? ""),
    price: String(product?.price ?? ""), stock: String(product?.stock ?? ""), minStock: String(product?.minStock ?? "5"),
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const vals = { cost: num(f.cost), price: num(f.price), stock: num(f.stock), minStock: num(f.minStock) };
    if (!f.name.trim() || !f.category.trim()) return setError("Completá nombre y categoría.");
    if (Object.values(vals).some((v) => !Number.isFinite(v) || v < 0)) return setError("Revisá los números: deben ser 0 o mayores.");
    if (!Number.isInteger(vals.stock) || !Number.isInteger(vals.minStock)) return setError("El stock debe ser un número entero.");
    const rec = { name: f.name.trim(), category: f.category.trim(), ...vals };
    const ok = await act(
      () => (product ? api.updateProduct(product.id, rec) : api.createProduct(rec)),
      product ? "Producto actualizado" : "Producto creado",
    );
    if (ok) onClose();
  };
  const field = (k: keyof typeof f, label: string, extra?: React.ComponentProps<"input">) => (
    <div className="flex flex-col gap-1"><Label htmlFor={`f-${k}`}>{label}</Label><Input id={`f-${k}`} value={f[k]} onChange={set(k)} {...extra} /></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{product ? "Editar producto" : "Nuevo producto"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">{field("name", "Nombre")}</div>
          <div className="col-span-2">{field("category", "Categoría", { list: "cats" })}<datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist></div>
          {field("cost", "Costo", { inputMode: "decimal" })}
          {field("price", "Precio de venta", { inputMode: "decimal" })}
          {field("stock", "Stock actual", { inputMode: "numeric" })}
          {field("minStock", "Stock mínimo", { inputMode: "numeric" })}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EntryDialog({ product, onClose, act }: { product: Product; onClose: () => void; act: Act }) {
  const [qty, setQty] = useState("");
  const [error, setError] = useState("");
  const save = async () => {
    const n = num(qty);
    if (!Number.isInteger(n) || n <= 0) return setError("Ingresá una cantidad entera mayor a 0.");
    if (await act(() => api.stockEntry(product.id, n), `+${n} u. de ${product.name}`)) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Entrada de mercadería · {product.name}</DialogTitle></DialogHeader>
        <p className="text-sm">Stock actual: {product.stock} u.</p>
        <div className="flex flex-col gap-1"><Label htmlFor="entrada">Cantidad que ingresa</Label><Input id="entrada" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()}>Sumar al stock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Caja ---------------- */

function CashView({ data, act }: { data: PosData; act: Act }) {
  const confirm = useConfirm();
  const now = Date.now();
  const sales = data.sales.filter((s) => isSameDay(s.at, now));
  const expenses = data.expenses.filter((e) => isSameDay(e.at, now));
  const payments = data.payments.filter((p) => isSameDay(p.at, now));
  const byMethod = (m: PayMethod) => sales.filter((s) => s.method === m).reduce((t, s) => t + s.total, 0);
  const collected = payments.reduce((t, p) => t + p.amount, 0);
  const rows = [
    { label: "Efectivo", value: byMethod("efectivo") },
    { label: "Transferencia", value: byMethod("transferencia") },
    { label: "Tarjeta", value: byMethod("tarjeta") },
    { label: "Cobros de fiados", value: collected },
    { label: "Vendido al fiado", value: byMethod("fiado") },
  ];
  const max = Math.max(...rows.map((r) => r.value), 1);
  const spent = expenses.reduce((t, e) => t + e.amount, 0);
  const income = rows.slice(0, 4).reduce((t, r) => t + r.value, 0);
  const cashInBox = byMethod("efectivo") + collected - spent;

  const [concept, setConcept] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [error, setError] = useState("");
  const addExpense = async () => {
    const n = num(amount);
    if (!concept.trim() || !Number.isFinite(n) || n <= 0) return setError("Completá concepto y un monto mayor a 0.");
    setError("");
    if (await act(() => api.createExpense({ concept: concept.trim(), category, amount: n }), "Gasto registrado")) {
      setConcept(""); setAmount("");
    }
  };

  type Mov = { id: string; at: number; kind: "venta" | "gasto" | "cobro"; text: string; amount: number; tag: string };
  const movs: Mov[] = [
    ...sales.map((s) => ({ id: s.id, at: s.at, kind: "venta" as const, text: s.lines.map((l) => `${l.qty}× ${l.name}`).join(", "), amount: s.total, tag: METHOD_LABEL[s.method] + (s.customer ? ` · ${s.customer}` : "") })),
    ...expenses.map((e) => ({ id: e.id, at: e.at, kind: "gasto" as const, text: e.concept, amount: -e.amount, tag: e.category })),
    ...payments.map((p) => ({ id: p.id, at: p.at, kind: "cobro" as const, text: `Pago de fiado · ${p.customer}`, amount: p.amount, tag: "Efectivo" })),
  ].sort((a, b) => b.at - a.at);

  const removeMov = async (m: Mov) => {
    const title = m.kind === "venta" ? "¿Anular esta venta?" : m.kind === "gasto" ? "¿Eliminar este gasto?" : "¿Eliminar este cobro?";
    if (!(await confirm({ title, description: m.kind === "venta" ? "Los productos vuelven al stock." : undefined, confirmLabel: "Confirmar", destructive: true }))) return;
    await act(
      () => (m.kind === "gasto" ? api.deleteExpense(m.id) : m.kind === "cobro" ? api.deletePayment(m.id) : api.deleteSale(m.id)),
      m.kind === "venta" ? "Venta anulada" : "Movimiento eliminado",
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
      <div className="flex flex-col gap-4">
        <section aria-labelledby="cierre" className="rounded-xl border bg-card p-4">
          <h2 id="cierre" className="text-base font-semibold">Cierre de hoy · {new Date(now).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}</h2>
          <figure className="mt-3" aria-labelledby="ing-cap">
            <figcaption id="ing-cap" className="mb-2 text-sm font-medium">Ingresos por forma de pago</figcaption>
            <ul className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.label} className="text-sm">
                  <div className="flex justify-between"><span>{r.label}</span><span className="font-medium tabular-nums">{money(r.value)}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true"><div className={cn("h-full rounded-full", r.label === "Vendido al fiado" ? "bg-amber-600" : "bg-primary")} style={{ width: `${(r.value / max) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          </figure>
          <dl className="mt-4 flex flex-col gap-1 border-t pt-3 text-sm">
            <div className="flex justify-between"><dt>Total cobrado</dt><dd className="tabular-nums">{money(income)}</dd></div>
            <div className="flex justify-between"><dt>Gastos</dt><dd className="tabular-nums">−{money(spent)}</dd></div>
            <div className="flex justify-between font-semibold"><dt>Resultado del día</dt><dd className="tabular-nums">{money(income - spent)}</dd></div>
            <div className="mt-2 flex justify-between rounded-lg bg-muted p-2 text-base font-semibold"><dt>Efectivo que debería haber en caja</dt><dd className="tabular-nums">{money(cashInBox)}</dd></div>
          </dl>
        </section>
        <section aria-labelledby="nuevo-gasto" className="flex flex-col gap-2 rounded-xl border bg-card p-4">
          <h2 id="nuevo-gasto" className="text-base font-semibold">Registrar gasto</h2>
          <div className="flex flex-col gap-1"><Label htmlFor="g-concepto">Concepto</Label><Input id="g-concepto" value={concept} onChange={(e) => setConcept(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1"><Label htmlFor="g-monto">Monto</Label><Input id="g-monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            <div className="flex flex-col gap-1"><Label htmlFor="g-cat">Categoría</Label>
              <NativeSelect id="g-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                {EXPENSE_CATEGORIES.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
              </NativeSelect>
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button onClick={() => void addExpense()}>Agregar gasto</Button>
        </section>
      </div>
      <section aria-labelledby="movs" className="rounded-xl border bg-card">
        <h2 id="movs" className="border-b p-4 text-base font-semibold">Movimientos de hoy · {movs.length}</h2>
        <ul className="divide-y">
          {movs.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-12 text-sm tabular-nums">{hhmm(m.at)}</span>
              <Badge variant="outline" className={cn("w-16 justify-center", m.kind === "gasto" ? "border-red-700 text-red-800 dark:text-red-300" : m.kind === "cobro" ? "border-blue-700 text-blue-800 dark:text-blue-300" : "border-green-700 text-green-800 dark:text-green-300")}>
                {m.kind === "venta" ? "Venta" : m.kind === "gasto" ? "Gasto" : "Cobro"}
              </Badge>
              <span className="min-w-0 flex-1 text-sm"><span className="block truncate">{m.text}</span><span className="text-xs">{m.tag}</span></span>
              <span className={cn("text-sm font-semibold tabular-nums", m.amount < 0 && "text-red-800 dark:text-red-300")}>{m.amount < 0 ? `−${money(-m.amount)}` : money(m.amount)}</span>
              <Button size="icon-sm" variant="ghost" aria-label={m.kind === "venta" ? "Anular venta" : "Eliminar movimiento"} onClick={() => removeMov(m)}><Trash2 /></Button>
            </li>
          ))}
          {!movs.length && <li className="p-8 text-center text-sm">Todavía no hay movimientos hoy</li>}
        </ul>
      </section>
    </div>
  );
}

/* ---------------- Fiados ---------------- */

function DebtsView({ data, act }: { data: PosData; act: Act }) {
  const [paying, setPaying] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const accounts = useMemo(() => {
    const m = new Map<string, { owed: number; paid: number; last: number }>();
    for (const s of data.sales) if (s.method === "fiado" && s.customer) {
      const a = m.get(s.customer) ?? { owed: 0, paid: 0, last: 0 };
      a.owed += s.total; a.last = Math.max(a.last, s.at); m.set(s.customer, a);
    }
    for (const p of data.payments) {
      const a = m.get(p.customer) ?? { owed: 0, paid: 0, last: 0 };
      a.paid += p.amount; a.last = Math.max(a.last, p.at); m.set(p.customer, a);
    }
    return Array.from(m, ([name, a]) => ({ name, ...a, balance: a.owed - a.paid })).sort((a, b) => b.balance - a.balance);
  }, [data.sales, data.payments]);
  const totalDue = accounts.reduce((t, a) => t + Math.max(a.balance, 0), 0);

  const pay = async (name: string, balance: number) => {
    const n = num(amount);
    if (!Number.isFinite(n) || n <= 0) return setError("Ingresá un monto mayor a 0.");
    if (n > balance) return setError(`El saldo es ${money(balance)}.`);
    if (await act(() => api.createPayment({ customer: name, amount: n }), `Pago de ${name} registrado`)) {
      setPaying(null); setAmount(""); setError("");
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">Total por cobrar: <span className="text-base font-semibold tabular-nums">{money(totalDue)}</span></p>
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {accounts.map((a) => (
          <li key={a.name} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium">{a.name}</span>
              <Badge className={cn("border-0", a.balance > 0 ? "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" : "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200")}>
                {a.balance > 0 ? "Debe" : "Al día"}
              </Badge>
            </div>
            <span className="text-2xl font-semibold tabular-nums">{money(Math.max(a.balance, 0))}</span>
            <div className="h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-green-700" style={{ width: `${a.owed ? Math.min(a.paid / a.owed, 1) * 100 : 0}%` }} /></div>
            <span className="text-xs">Pagó {money(a.paid)} de {money(a.owed)} · último movimiento {new Date(a.last).toLocaleDateString("es-AR")}</span>
            {paying === a.name ? (
              <div className="flex flex-col gap-1">
                <Label htmlFor={`pago-${a.name}`}>Monto del pago</Label>
                <div className="flex gap-2">
                  <Input id={`pago-${a.name}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
                  <Button onClick={() => void pay(a.name, a.balance)}>Registrar</Button>
                  <Button variant="ghost" onClick={() => { setPaying(null); setError(""); }}>Cancelar</Button>
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              </div>
            ) : (
              a.balance > 0 && <Button variant="outline" onClick={() => { setPaying(a.name); setAmount(String(a.balance)); }}>Registrar pago</Button>
            )}
          </li>
        ))}
        {!accounts.length && <li className="col-span-full rounded-xl border border-dashed p-8 text-center text-sm">No hay clientes con fiado</li>}
      </ul>
    </div>
  );
}
