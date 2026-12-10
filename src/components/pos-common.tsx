import { useState, type ReactNode } from "react";
import { Package } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import {
  EXPENSE_CATEGORIES, api, hhmm, imageUrl, money, num, usePos, type CashSession, type PosData, type Product,
} from "@/lib/pos-data";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-3 lg:px-6">
      <h1 className="mr-auto text-xl font-bold tracking-tight lg:text-2xl">{title}</h1>
      {children}
    </header>
  );
}

export function ProductThumb({ product, className }: { product: Pick<Product, "id" | "imageVer" | "name">; className?: string }) {
  const src = imageUrl(product);
  const [failed, setFailed] = useState(false);
  return (
    <span className={cn("flex items-center justify-center overflow-hidden rounded-md bg-slate-100", className)}>
      {src && !failed
        ? <img src={src} alt="" loading="lazy" className="size-full object-cover" onError={() => setFailed(true)} />
        : <Package className="size-1/2 text-slate-400" aria-hidden="true" />}
    </span>
  );
}

export function stockTone(p: Product) {
  if (p.stock <= 0) return { badge: "bg-red-100 text-red-800", alert: true };
  if (p.stock <= p.minStock) return { badge: "bg-red-100 text-red-800", alert: true };
  if (p.stock <= p.minStock * 2) return { badge: "bg-amber-100 text-amber-900", alert: false };
  return { badge: "bg-green-100 text-green-800", alert: false };
}

export const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1"><Label htmlFor={id}>{label}</Label>{children}</div>
);

/* ---------- Nuevo gasto ---------- */
export function ExpenseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, act } = usePos();
  const [concept, setConcept] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [supplier, setSupplier] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const n = num(amount);
    if (!concept.trim()) return setError("Escribí el concepto del gasto.");
    if (!Number.isFinite(n) || n <= 0) return setError("Ingresá un monto mayor a 0.");
    setBusy(true);
    const ok = await act(() => api.createExpense({ concept: concept.trim(), category, amount: n, supplier: supplier || undefined }), `Gasto de ${money(n)} registrado`);
    setBusy(false);
    if (ok) { setConcept(""); setAmount(""); setSupplier(""); setError(""); onClose(); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuevo gasto</DialogTitle><DialogDescription>Se descuenta del efectivo de la caja.</DialogDescription></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field id="g-concepto" label="Concepto"><Input id="g-concepto" value={concept} onChange={(e) => setConcept(e.target.value)} autoFocus /></Field></div>
          <Field id="g-monto" label="Monto"><Input id="g-monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$" /></Field>
          <Field id="g-cat" label="Categoría">
            <NativeSelect id="g-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
            </NativeSelect>
          </Field>
          {data.suppliers.length > 0 && (
            <div className="sm:col-span-2"><Field id="g-prov" label="Proveedor (opcional)">
              <NativeSelect id="g-prov" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <NativeSelectOption value="">Sin proveedor</NativeSelectOption>
                {data.suppliers.map((s) => <NativeSelectOption key={s.id} value={s.name}>{s.name}</NativeSelectOption>)}
              </NativeSelect>
            </Field></div>
          )}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button className="bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={() => void save()}>Registrar gasto</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Caja ---------- */
export function cashSummary(data: PosData, s: CashSession, until = Date.now()) {
  const inRange = (t: number) => t >= s.openedAt && t <= until;
  const cashSales = data.sales.filter((x) => x.method === "efectivo" && inRange(x.at)).reduce((t, x) => t + x.total, 0);
  const collected = data.payments.filter((x) => inRange(x.at)).reduce((t, x) => t + x.amount, 0);
  const spent = data.expenses.filter((x) => inRange(x.at)).reduce((t, x) => t + x.amount, 0);
  const otherSales = data.sales.filter((x) => x.method !== "efectivo" && x.method !== "fiado" && inRange(x.at)).reduce((t, x) => t + x.total, 0);
  return { cashSales, collected, spent, otherSales, expected: s.opening + cashSales + collected - spent };
}

export function CashDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, act } = usePos();
  const session = data.cashSessions.find((c) => !c.closedAt);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sum = session ? cashSummary(data, session) : null;
  const counted = num(amount);

  const submit = async () => {
    const n = amount.trim() === "" && !session ? 0 : counted;
    if (!Number.isFinite(n) || n < 0) return setError("Ingresá un monto válido.");
    setBusy(true);
    const ok = session
      ? await act(() => api.closeCash(n, note.trim() || undefined), "Caja cerrada")
      : await act(() => api.openCash(n), `Caja abierta con ${money(n)}`);
    setBusy(false);
    if (ok) { setAmount(""); setNote(""); setError(""); onClose(); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{session ? "Cerrar caja" : "Abrir caja"}</DialogTitle>
          <DialogDescription>
            {session ? `Abierta hoy a las ${hhmm(session.openedAt)}. Contá el efectivo y registralo.` : "Indicá con cuánto efectivo arranca la caja."}
          </DialogDescription>
        </DialogHeader>
        {sum && session && (
          <dl className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm">
            <div className="flex justify-between"><dt>Monto inicial</dt><dd className="tabular-nums">{money(session.opening)}</dd></div>
            <div className="flex justify-between"><dt>Ventas en efectivo</dt><dd className="tabular-nums">+{money(sum.cashSales)}</dd></div>
            <div className="flex justify-between"><dt>Cobros de fiados</dt><dd className="tabular-nums">+{money(sum.collected)}</dd></div>
            <div className="flex justify-between"><dt>Gastos</dt><dd className="tabular-nums">−{money(sum.spent)}</dd></div>
            <div className="mt-1 flex justify-between border-t pt-1 font-semibold"><dt>Debería haber</dt><dd className="tabular-nums">{money(sum.expected)}</dd></div>
            <div className="flex justify-between text-xs text-muted-foreground"><dt>Ventas con transferencia o tarjeta</dt><dd className="tabular-nums">{money(sum.otherSales)}</dd></div>
          </dl>
        )}
        <Field id="caja-monto" label={session ? "Efectivo contado" : "Monto inicial"}>
          <Input id="caja-monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$ 0" autoFocus />
        </Field>
        {session && sum && Number.isFinite(counted) && amount.trim() !== "" && (
          <p className={cn("text-sm font-medium", Math.abs(counted - sum.expected) < 1 ? "text-green-800" : "text-red-800")}>
            {Math.abs(counted - sum.expected) < 1 ? "La caja cuadra." : counted > sum.expected ? `Sobran ${money(counted - sum.expected)}` : `Faltan ${money(sum.expected - counted)}`}
          </p>
        )}
        {session && <Field id="caja-nota" label="Nota (opcional)"><Input id="caja-nota" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button className="bg-slate-900 text-white hover:bg-slate-800" disabled={busy || (!!session && amount.trim() === "")} onClick={() => void submit()}>
            {session ? "Cerrar caja" : "Abrir caja"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Período ---------- */
export type Period = "hoy" | "semana" | "mes" | "anio";
export const PERIOD_LABEL: Record<Period, string> = { hoy: "Hoy", semana: "Últimos 7 días", mes: "Este mes", anio: "Este año" };
export function periodStart(p: Period) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  if (p === "semana") d.setDate(d.getDate() - 6);
  if (p === "mes") d.setDate(1);
  if (p === "anio") { d.setMonth(0); d.setDate(1); }
  return d.getTime();
}
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div role="group" aria-label="Período" className="flex flex-wrap gap-1 rounded-lg border bg-background p-1">
      {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
        <Button key={p} size="sm" variant={value === p ? "default" : "ghost"} aria-pressed={value === p} onClick={() => onChange(p)}>{PERIOD_LABEL[p]}</Button>
      ))}
    </div>
  );
}

export function Kpi({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-bold tabular-nums", tone === "good" && "text-green-800", tone === "bad" && "text-red-800")}>{value}</p>
    </div>
  );
}
