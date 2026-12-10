import { useMemo, useState } from "react";
import { MessageCircle, Search, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Field, Kpi, PageHeader } from "@/components/pos-common";
import { ContactDialog, waLink } from "@/components/contacts";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { api, debtAccounts, money, num, usePos, type Contact } from "@/lib/pos-data";

export function CustomersPage() {
  const { data, act } = usePos();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [paying, setPaying] = useState<{ name: string; balance: number } | null>(null);

  const rows = useMemo(() => {
    const debts = debtAccounts(data);
    const spent = new Map<string, number>();
    for (const s of data.sales) if (s.customer) spent.set(s.customer.toLowerCase(), (spent.get(s.customer.toLowerCase()) ?? 0) + s.total);
    return data.customers.map((c) => {
      const d = debts.get(c.name.toLowerCase());
      return { c, balance: d ? d.owed - d.paid : 0, owed: d?.owed ?? 0, paid: d?.paid ?? 0, spent: spent.get(c.name.toLowerCase()) ?? 0 };
    }).sort((a, b) => b.balance - a.balance || a.c.name.localeCompare(b.c.name));
  }, [data]);
  const q = query.trim().toLowerCase();
  const visible = rows.filter((r) => (!q || r.c.name.toLowerCase().includes(q) || r.c.phone.includes(q)) && (!onlyDebt || r.balance > 0));
  const totalDue = rows.reduce((t, r) => t + Math.max(r.balance, 0), 0);

  const remove = async (c: Contact) => {
    if (await confirm({ title: `¿Eliminar a ${c.name}?`, description: "Sus ventas anteriores se conservan.", confirmLabel: "Eliminar", destructive: true }))
      await act(() => api.deleteCustomer(c.id), "Cliente eliminado");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Clientes"><Button onClick={() => setEditing("new")}><UserPlus aria-hidden="true" />Crear cliente</Button></PageHeader>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Kpi label="Clientes" value={String(rows.length)} />
          <Kpi label="Total por cobrar (fiados)" value={money(totalDue)} tone={totalDue ? "bad" : undefined} />
          <Kpi label="Clientes que deben" value={String(rows.filter((r) => r.balance > 0).length)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Buscar cliente" placeholder="Buscar cliente" value={query} onChange={(e) => setQuery(e.target.value)} className="bg-card pl-8" />
          </div>
          <Button variant={onlyDebt ? "default" : "outline"} aria-pressed={onlyDebt} onClick={() => setOnlyDebt((v) => !v)}>Solo los que deben</Button>
        </div>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ c, balance, owed, paid, spent }) => {
            const wa = waLink(c.phone, balance > 0 ? `Hola ${c.name}, te recordamos que tenés un saldo pendiente de ${money(balance)} en ${data.settings.businessName}.` : undefined);
            return (
              <li key={c.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">{c.phone || "Sin teléfono"}{c.notes ? ` · ${c.notes}` : ""}</span>
                  </span>
                  <Badge className={cn("border-0", balance > 0 ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800")}>{balance > 0 ? "Debe" : "Al día"}</Badge>
                </div>
                <span className="text-2xl font-bold tabular-nums">{money(Math.max(balance, 0))}</span>
                {owed > 0 && <div className="h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-green-700" style={{ width: `${Math.min(paid / owed, 1) * 100}%` }} /></div>}
                <span className="text-xs text-muted-foreground">Compró {money(spent)} en total{owed > 0 ? ` · pagó ${money(paid)} de ${money(owed)} fiado` : ""}</span>
                <div className="mt-1 flex flex-wrap gap-1">
                  {balance > 0 && <Button size="sm" onClick={() => setPaying({ name: c.name, balance })}>Registrar pago</Button>}
                  {wa && <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" />WhatsApp</a></Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(c)}>Editar</Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Eliminar a ${c.name}`} onClick={() => void remove(c)}><Trash2 /></Button>
                </div>
              </li>
            );
          })}
          {!visible.length && <li className="col-span-full rounded-xl border border-dashed p-8 text-center text-sm">{rows.length ? "Ningún cliente coincide." : "Todavía no hay clientes. Se crean solos al vender con nombre de cliente, o con “Crear cliente”."}</li>}
        </ul>
      </div>
      {editing && (
        <ContactDialog title={editing === "new" ? "Crear cliente" : "Editar cliente"} contact={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSave={(c) => act(() => (editing === "new" ? api.createCustomer(c) : api.updateCustomer(editing.id, c)), "Cliente guardado")} />
      )}
      {paying && <PaymentDialog name={paying.name} balance={paying.balance} onClose={() => setPaying(null)} />}
    </div>
  );
}

function PaymentDialog({ name, balance, onClose }: { name: string; balance: number; onClose: () => void }) {
  const { act } = usePos();
  const [amount, setAmount] = useState(String(balance));
  const [error, setError] = useState("");
  const save = async () => {
    const n = num(amount);
    if (!Number.isFinite(n) || n <= 0) return setError("Ingresá un monto mayor a 0.");
    if (n > balance) return setError(`El saldo es ${money(balance)}.`);
    if (await act(() => api.createPayment({ customer: name, amount: n }), `Pago de ${name} registrado`)) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Registrar pago · {name}</DialogTitle><DialogDescription>Saldo actual: {money(balance)}. El pago entra a la caja como efectivo.</DialogDescription></DialogHeader>
        <Field id="pago-monto" label="Monto del pago"><Input id="pago-monto" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()}>Registrar pago</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
