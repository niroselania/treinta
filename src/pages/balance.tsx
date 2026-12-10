import { useState } from "react";
import { Link } from "react-router-dom";
import { Printer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExpenseDialog, Kpi, PageHeader, PeriodPicker, periodStart, type Period } from "@/components/pos-common";
import { printTicket } from "@/pages/vender";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { METHOD_LABEL, api, hhmm, money, usePos } from "@/lib/pos-data";

const fecha = (t: number) => new Date(t).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit" });

export function BalancePage() {
  const { data, act } = usePos();
  const confirm = useConfirm();
  const [period, setPeriod] = useState<Period>("hoy");
  const [expenseOpen, setExpenseOpen] = useState(false);
  const from = periodStart(period);
  const sales = data.sales.filter((s) => s.at >= from).sort((a, b) => b.at - a.at);
  const expenses = data.expenses.filter((e) => e.at >= from).sort((a, b) => b.at - a.at);
  const payments = data.payments.filter((p) => p.at >= from).sort((a, b) => b.at - a.at);

  const cobradas = sales.filter((s) => s.method !== "fiado").reduce((t, s) => t + s.total, 0);
  const fiado = sales.filter((s) => s.method === "fiado").reduce((t, s) => t + s.total, 0);
  const cobros = payments.reduce((t, p) => t + p.amount, 0);
  const gastos = expenses.reduce((t, e) => t + e.amount, 0);
  const ingresos = cobradas + cobros;
  const byMethod = (["efectivo", "transferencia", "tarjeta"] as const).map((m) => ({ m, v: sales.filter((s) => s.method === m).reduce((t, s) => t + s.total, 0) }));

  const voidSale = async (id: string, n: number) => {
    if (await confirm({ title: `¿Anular la venta N° ${n}?`, description: "Los productos vuelven al stock.", confirmLabel: "Anular venta", destructive: true }))
      await act(() => api.deleteSale(id), "Venta anulada");
  };
  const delExpense = async (id: string) => {
    if (await confirm({ title: "¿Eliminar este gasto?", confirmLabel: "Eliminar", destructive: true })) await act(() => api.deleteExpense(id), "Gasto eliminado");
  };
  const delPayment = async (id: string) => {
    if (await confirm({ title: "¿Eliminar este cobro?", description: "El saldo vuelve a la cuenta del cliente.", confirmLabel: "Eliminar", destructive: true })) await act(() => api.deletePayment(id), "Cobro eliminado");
  };
  const when = (t: number) => (period === "hoy" ? hhmm(t) : `${fecha(t)} ${hhmm(t)}`);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Balance">
        <Button asChild variant="outline" className="border-green-700 bg-green-50 text-green-900 hover:bg-green-100"><Link to="/vender">Nueva venta</Link></Button>
        <Button variant="outline" className="border-red-700 bg-red-50 text-red-900 hover:bg-red-100" onClick={() => setExpenseOpen(true)}>Nuevo gasto</Button>
      </PageHeader>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <PeriodPicker value={period} onChange={setPeriod} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Ingresos" value={money(ingresos)} tone="good" />
          <Kpi label="Egresos" value={money(gastos)} tone="bad" />
          <Kpi label="Balance" value={money(ingresos - gastos)} tone={ingresos - gastos >= 0 ? "good" : "bad"} />
          <Kpi label="Vendido al fiado (sin cobrar)" value={money(fiado)} />
        </div>
        <p className="text-sm text-muted-foreground">
          {byMethod.map(({ m, v }) => `${METHOD_LABEL[m]}: ${money(v)}`).join(" · ")} · Cobros de fiados: {money(cobros)}
        </p>

        <Tabs defaultValue="ingresos" className="gap-3">
          <TabsList>
            <TabsTrigger value="ingresos">Ventas ({sales.length})</TabsTrigger>
            <TabsTrigger value="egresos">Gastos ({expenses.length})</TabsTrigger>
            <TabsTrigger value="cobros">Cobros de fiados ({payments.length})</TabsTrigger>
            <TabsTrigger value="cajas">Cierres de caja</TabsTrigger>
          </TabsList>
          <TabsContent value="ingresos">
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader><TableRow>
                  <TableHead scope="col">N°</TableHead><TableHead scope="col">Hora</TableHead><TableHead scope="col">Detalle</TableHead>
                  <TableHead scope="col">Pago</TableHead><TableHead scope="col" className="text-right">Total</TableHead>
                  <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {sales.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="tabular-nums">{s.number || "—"}</TableCell>
                      <TableCell className="tabular-nums">{when(s.at)}</TableCell>
                      <TableCell className="max-w-80"><span className="line-clamp-2 text-sm">{s.lines.map((l) => `${l.qty}× ${l.name}`).join(", ")}</span></TableCell>
                      <TableCell><Badge variant="outline" className={cn(s.method === "fiado" && "border-amber-700 text-amber-900")}>{METHOD_LABEL[s.method]}</Badge>{s.customer && <span className="ml-1 text-xs">{s.customer}</span>}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{money(s.total)}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button size="icon-sm" variant="ghost" aria-label={`Imprimir venta ${s.number}`} onClick={() => printTicket(s, data.settings.businessName)}><Printer /></Button>
                          <Button size="icon-sm" variant="ghost" aria-label={`Anular venta ${s.number}`} onClick={() => void voidSale(s.id, s.number)}><Trash2 /></Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!sales.length && <TableRow><TableCell colSpan={6} className="py-8 text-center">Sin ventas en este período</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
          <TabsContent value="egresos">
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader><TableRow>
                  <TableHead scope="col">Hora</TableHead><TableHead scope="col">Concepto</TableHead><TableHead scope="col">Categoría</TableHead>
                  <TableHead scope="col">Proveedor</TableHead><TableHead scope="col" className="text-right">Monto</TableHead>
                  <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {expenses.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="tabular-nums">{when(e.at)}</TableCell><TableCell>{e.concept}</TableCell><TableCell>{e.category}</TableCell>
                      <TableCell>{e.supplier ?? "—"}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-red-800">−{money(e.amount)}</TableCell>
                      <TableCell><div className="flex justify-end"><Button size="icon-sm" variant="ghost" aria-label={`Eliminar gasto ${e.concept}`} onClick={() => void delExpense(e.id)}><Trash2 /></Button></div></TableCell>
                    </TableRow>
                  ))}
                  {!expenses.length && <TableRow><TableCell colSpan={6} className="py-8 text-center">Sin gastos en este período</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
          <TabsContent value="cobros">
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader><TableRow>
                  <TableHead scope="col">Hora</TableHead><TableHead scope="col">Cliente</TableHead><TableHead scope="col" className="text-right">Monto</TableHead>
                  <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="tabular-nums">{when(p.at)}</TableCell><TableCell>{p.customer}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{money(p.amount)}</TableCell>
                      <TableCell><div className="flex justify-end"><Button size="icon-sm" variant="ghost" aria-label={`Eliminar cobro de ${p.customer}`} onClick={() => void delPayment(p.id)}><Trash2 /></Button></div></TableCell>
                    </TableRow>
                  ))}
                  {!payments.length && <TableRow><TableCell colSpan={4} className="py-8 text-center">Sin cobros en este período</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
          <TabsContent value="cajas">
            <div className="overflow-x-auto rounded-xl border bg-card">
              <Table>
                <TableHeader><TableRow>
                  <TableHead scope="col">Apertura</TableHead><TableHead scope="col">Cierre</TableHead><TableHead scope="col" className="text-right">Inicial</TableHead>
                  <TableHead scope="col" className="text-right">Esperado</TableHead><TableHead scope="col" className="text-right">Contado</TableHead>
                  <TableHead scope="col" className="text-right">Diferencia</TableHead><TableHead scope="col">Nota</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {data.cashSessions.map((c) => {
                    const diff = c.counted !== undefined && c.expected !== undefined ? c.counted - c.expected : undefined;
                    return (
                      <TableRow key={c.id}>
                        <TableCell className="tabular-nums">{fecha(c.openedAt)} {hhmm(c.openedAt)}</TableCell>
                        <TableCell className="tabular-nums">{c.closedAt ? `${fecha(c.closedAt)} ${hhmm(c.closedAt)}` : <Badge className="border-0 bg-green-100 text-green-800">Abierta</Badge>}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(c.opening)}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.expected !== undefined ? money(c.expected) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.counted !== undefined ? money(c.counted) : "—"}</TableCell>
                        <TableCell className={cn("text-right font-semibold tabular-nums", diff !== undefined && Math.abs(diff) >= 1 && (diff < 0 ? "text-red-800" : "text-amber-900"))}>
                          {diff === undefined ? "—" : Math.abs(diff) < 1 ? "Cuadra" : diff > 0 ? `+${money(diff)}` : `−${money(-diff)}`}
                        </TableCell>
                        <TableCell className="text-sm">{c.note ?? ""}</TableCell>
                      </TableRow>
                    );
                  })}
                  {!data.cashSessions.length && <TableRow><TableCell colSpan={7} className="py-8 text-center">Todavía no abriste la caja. Usá “Abrir caja” en Vender.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      </div>
      <ExpenseDialog open={expenseOpen} onClose={() => setExpenseOpen(false)} />
    </div>
  );
}
