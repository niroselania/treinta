import { useState } from "react";
import { MessageCircle, Search, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kpi, PageHeader } from "@/components/pos-common";
import { ContactDialog, waLink } from "@/components/contacts";
import { useConfirm } from "@/hooks/use-confirm";
import { api, money, periodStartMonth, usePos, type Contact } from "@/lib/pos-data";

export function SuppliersPage() {
  const { data, act } = usePos();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const monthStart = periodStartMonth();
  const spent = (name: string, from = 0) => data.expenses.filter((e) => e.supplier === name && e.at >= from).reduce((t, e) => t + e.amount, 0);
  const q = query.trim().toLowerCase();
  const rows = data.suppliers.filter((s) => !q || s.name.toLowerCase().includes(q));

  const remove = async (c: Contact) => {
    if (await confirm({ title: `¿Eliminar a ${c.name}?`, description: "Los gastos ya registrados se conservan.", confirmLabel: "Eliminar", destructive: true }))
      await act(() => api.deleteSupplier(c.id), "Proveedor eliminado");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Proveedores"><Button onClick={() => setEditing("new")}><Truck aria-hidden="true" />Crear proveedor</Button></PageHeader>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <Kpi label="Proveedores" value={String(data.suppliers.length)} />
          <Kpi label="Pagado a proveedores este mes" value={money(data.suppliers.reduce((t, s) => t + spent(s.name, monthStart), 0))} />
        </div>
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <Input aria-label="Buscar proveedor" placeholder="Buscar proveedor" value={query} onChange={(e) => setQuery(e.target.value)} className="bg-card pl-8" />
        </div>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((s) => {
            const wa = waLink(s.phone);
            return (
              <li key={s.id} className="flex flex-col gap-1 rounded-xl border bg-card p-4">
                <span className="font-semibold">{s.name}</span>
                <span className="text-xs text-muted-foreground">{s.phone || "Sin teléfono"}{s.notes ? ` · ${s.notes}` : ""}</span>
                <span className="text-sm">Este mes: <span className="font-semibold tabular-nums">{money(spent(s.name, monthStart))}</span> · Total: <span className="tabular-nums">{money(spent(s.name))}</span></span>
                <div className="mt-2 flex flex-wrap gap-1">
                  {wa && <Button size="sm" variant="outline" asChild><a href={wa} target="_blank" rel="noreferrer"><MessageCircle aria-hidden="true" />WhatsApp</a></Button>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing(s)}>Editar</Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Eliminar a ${s.name}`} onClick={() => void remove(s)}><Trash2 /></Button>
                </div>
              </li>
            );
          })}
          {!rows.length && <li className="col-span-full rounded-xl border border-dashed p-8 text-center text-sm">{data.suppliers.length ? "Ningún proveedor coincide." : "Agregá tus proveedores para asociarles los gastos."}</li>}
        </ul>
      </div>
      {editing && (
        <ContactDialog title={editing === "new" ? "Crear proveedor" : "Editar proveedor"} contact={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSave={(c) => act(() => (editing === "new" ? api.createSupplier(c) : api.updateSupplier(editing.id, c)), "Proveedor guardado")} />
      )}
    </div>
  );
}
