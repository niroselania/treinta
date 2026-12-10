import { useMemo, useState } from "react";
import { Kpi, PageHeader, PeriodPicker, periodStart, type Period } from "@/components/pos-common";
import { METHOD_LABEL, money, usePos, type PayMethod } from "@/lib/pos-data";

const dayKey = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function StatsPage() {
  const { data } = usePos();
  const [period, setPeriod] = useState<Period>("mes");
  const from = periodStart(period);
  const sales = data.sales.filter((s) => s.at >= from);
  const expenses = data.expenses.filter((e) => e.at >= from);

  const stats = useMemo(() => {
    const total = sales.reduce((t, s) => t + s.total, 0);
    let cost = 0;
    const prods = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const s of sales) {
      const f = 1 - s.discountPct / 100;
      for (const l of s.lines) {
        cost += l.cost * l.qty;
        const k = l.productId ?? `libre:${l.name}`;
        const p = prods.get(k) ?? { name: l.name, qty: 0, revenue: 0 };
        p.qty += l.qty; p.revenue += l.qty * l.price * f; prods.set(k, p);
      }
    }
    const top = [...prods.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10);
    // ventas por día (o por mes si es el año)
    const byYear = period === "anio";
    const buckets = new Map<number, number>();
    const start = new Date(from);
    const end = new Date(); end.setHours(0, 0, 0, 0);
    if (byYear) for (let m = 0; m <= end.getMonth(); m++) buckets.set(new Date(start.getFullYear(), m, 1).getTime(), 0);
    else for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) buckets.set(d.getTime(), 0);
    for (const s of sales) {
      const k = byYear ? new Date(new Date(s.at).getFullYear(), new Date(s.at).getMonth(), 1).getTime() : dayKey(s.at);
      buckets.set(k, (buckets.get(k) ?? 0) + s.total);
    }
    const series = [...buckets.entries()].sort((a, b) => a[0] - b[0]);
    const methods = (Object.keys(METHOD_LABEL) as PayMethod[]).map((m) => ({ m, v: sales.filter((s) => s.method === m).reduce((t, s) => t + s.total, 0) }));
    const byCat = new Map<string, number>();
    for (const e of expenses) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amount);
    return { total, cost, top, series, methods, byYear, expCats: [...byCat.entries()].sort((a, b) => b[1] - a[1]) };
  }, [sales, expenses, from, period]);

  const gastos = expenses.reduce((t, e) => t + e.amount, 0);
  const margin = stats.total - stats.cost;
  const maxS = Math.max(...stats.series.map(([, v]) => v), 1);
  const maxTop = Math.max(...stats.top.map((p) => p.revenue), 1);
  const maxM = Math.max(...stats.methods.map((m) => m.v), 1);
  const maxE = Math.max(...stats.expCats.map(([, v]) => v), 1);
  const label = (t: number) => stats.byYear
    ? new Date(t).toLocaleDateString("es-AR", { month: "short" })
    : new Date(t).toLocaleDateString("es-AR", { day: "numeric", month: "numeric" });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Estadísticas" />
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <PeriodPicker value={period} onChange={setPeriod} />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Ventas" value={money(stats.total)} />
          <Kpi label="Cantidad de ventas" value={String(sales.length)} />
          <Kpi label="Ticket promedio" value={money(sales.length ? stats.total / sales.length : 0)} />
          <Kpi label="Ganancia (ventas − costo − gastos)" value={money(margin - gastos)} tone={margin - gastos >= 0 ? "good" : "bad"} />
        </div>

        <section aria-labelledby="t-serie" className="rounded-xl border bg-card p-4">
          <h2 id="t-serie" className="mb-3 text-base font-semibold">Ventas por {stats.byYear ? "mes" : "día"}</h2>
          <figure aria-label={`Gráfico de ventas por ${stats.byYear ? "mes" : "día"}`}>
            <div className="flex h-48 items-end gap-1 overflow-x-auto">
              {stats.series.map(([k, v]) => (
                <div key={k} className="flex h-full min-w-6 flex-1 flex-col items-center justify-end gap-1" title={`${label(k)}: ${money(v)}`}>
                  <div className="w-full rounded-t bg-amber-400" style={{ height: `${(v / maxS) * 100}%`, minHeight: v ? 3 : 0 }} />
                  <span className="text-[10px] tabular-nums text-muted-foreground">{label(k)}</span>
                </div>
              ))}
            </div>
            <figcaption className="sr-only">{stats.series.map(([k, v]) => `${label(k)}: ${money(v)}`).join("; ")}</figcaption>
          </figure>
        </section>

        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-labelledby="t-top" className="rounded-xl border bg-card p-4">
            <h2 id="t-top" className="mb-3 text-base font-semibold">Productos más vendidos</h2>
            <ol className="flex flex-col gap-2">
              {stats.top.map((p, i) => (
                <li key={p.name + i} className="text-sm">
                  <div className="flex justify-between gap-2"><span>{i + 1}. {p.name} <span className="text-muted-foreground">· {p.qty} u.</span></span><span className="font-semibold tabular-nums">{money(p.revenue)}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-amber-400" style={{ width: `${(p.revenue / maxTop) * 100}%` }} /></div>
                </li>
              ))}
              {!stats.top.length && <li className="py-6 text-center text-sm">Sin ventas en este período</li>}
            </ol>
          </section>
          <div className="flex flex-col gap-4">
            <section aria-labelledby="t-met" className="rounded-xl border bg-card p-4">
              <h2 id="t-met" className="mb-3 text-base font-semibold">Ventas por forma de pago</h2>
              <ul className="flex flex-col gap-2">
                {stats.methods.map(({ m, v }) => (
                  <li key={m} className="text-sm">
                    <div className="flex justify-between"><span>{METHOD_LABEL[m]}</span><span className="font-semibold tabular-nums">{money(v)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-slate-800" style={{ width: `${(v / maxM) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-labelledby="t-gas" className="rounded-xl border bg-card p-4">
              <h2 id="t-gas" className="mb-3 text-base font-semibold">Gastos por categoría</h2>
              <ul className="flex flex-col gap-2">
                {stats.expCats.map(([c, v]) => (
                  <li key={c} className="text-sm">
                    <div className="flex justify-between"><span>{c}</span><span className="font-semibold tabular-nums">{money(v)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-red-700" style={{ width: `${(v / maxE) * 100}%` }} /></div>
                  </li>
                ))}
                {!stats.expCats.length && <li className="py-4 text-center text-sm">Sin gastos en este período</li>}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
