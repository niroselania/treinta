import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { toast } from "sonner";
import {
  AlertTriangle, BarChart3, Boxes, Menu, ReceiptText, RefreshCw, Settings, Store, Tag, Truck, Users, X,
} from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PosContext, usePosDataSource } from "@/lib/pos-data";

const NOTIFY = { ok: (m: string) => toast.success(m), error: (m: string) => toast.error(m) };

const NAV = [
  { group: "Gestioná tu negocio", items: [
    { to: "/vender", label: "Vender", icon: Tag },
    { to: "/balance", label: "Balance", icon: ReceiptText },
    { to: "/estadisticas", label: "Estadísticas", icon: BarChart3 },
    { to: "/inventario", label: "Inventario", icon: Boxes },
  ] },
  { group: "Gestioná tus contactos", items: [
    { to: "/clientes", label: "Clientes", icon: Users },
    { to: "/proveedores", label: "Proveedores", icon: Truck },
  ] },
];

function Sidebar({ businessName, ownerName, onNavigate }: { businessName: string; ownerName: string; onNavigate?: () => void }) {
  const initial = businessName.trim().charAt(0).toUpperCase() || "N";
  return (
    <div className="flex h-full flex-col gap-4 px-3 py-4">
      <div className="flex items-center gap-2 px-2">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground" aria-hidden="true"><Store className="size-4" /></span>
        <span className="text-lg font-bold tracking-tight">Caja y Ventas</span>
      </div>
      <div className="flex items-center gap-3 border-b px-2 pb-4">
        <span className="flex size-10 items-center justify-center rounded-full bg-slate-200 text-base font-semibold text-slate-700" aria-hidden="true">{initial}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{businessName}</span>
          <span className="block truncate text-xs text-muted-foreground">{ownerName || "Propietario"}</span>
        </span>
      </div>
      <nav aria-label="Menú principal" className="flex flex-1 flex-col gap-4 overflow-y-auto">
        {NAV.map((g) => (
          <div key={g.group}>
            <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{g.group}</p>
            <ul className="flex flex-col gap-0.5">
              {g.items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink to={to} onClick={onNavigate}
                    className={({ isActive }) => cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-ring",
                      isActive && "bg-primary/40 font-semibold hover:bg-primary/40",
                    )}>
                    <Icon className="size-4" aria-hidden="true" />{label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="mt-auto border-t pt-3">
          <NavLink to="/configuracion" onClick={onNavigate}
            className={({ isActive }) => cn("flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-amber-50 focus-visible:outline-2 focus-visible:outline-ring", isActive && "bg-primary/40 font-semibold")}>
            <Settings className="size-4" aria-hidden="true" />Configuraciones
          </NavLink>
        </div>
      </nav>
    </div>
  );
}

export function AppShell() {
  const store = usePosDataSource(NOTIFY);
  const { pathname } = useLocation();
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [pathname]);
  const { settings } = store.data;
  useEffect(() => { document.title = `${settings.businessName} · Caja y Ventas`; }, [settings.businessName]);

  return (
    <PosContext.Provider value={store}>
      <a href="#area-trabajo" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:outline-2 focus:outline-ring">
        Ir al contenido
      </a>
      <div className="flex h-dvh overflow-hidden">
        <aside className="hidden w-60 shrink-0 border-r bg-sidebar lg:block">
          <Sidebar businessName={settings.businessName} ownerName={settings.ownerName} />
        </aside>
        {drawer && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú">
            <button type="button" className="absolute inset-0 bg-black/40" aria-label="Cerrar menú" onClick={() => setDrawer(false)} />
            <div className="relative h-full w-64 bg-sidebar shadow-xl">
              <Button variant="ghost" size="icon-sm" className="absolute right-2 top-3" aria-label="Cerrar menú" onClick={() => setDrawer(false)}><X /></Button>
              <Sidebar businessName={settings.businessName} ownerName={settings.ownerName} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b bg-card px-3 py-2 lg:hidden">
            <Button variant="ghost" size="icon-sm" aria-label="Abrir menú" onClick={() => setDrawer(true)}><Menu /></Button>
            <span className="truncate text-sm font-semibold">{settings.businessName}</span>
          </div>
          {store.status === "error" && (
            <div role="alert" className="m-3 flex flex-wrap items-center gap-2 rounded-lg border border-red-700 bg-red-50 p-3 text-sm text-red-950">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              No se pudo conectar con el servidor.
              <Button size="sm" variant="outline" onClick={() => void store.reload()}><RefreshCw aria-hidden="true" />Reintentar</Button>
            </div>
          )}
          <main id="area-trabajo" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
            {store.status === "loading" ? <p role="status" className="py-16 text-center text-sm">Cargando datos…</p> : <Outlet />}
          </main>
        </div>
      </div>
      <Toaster position="top-center" />
    </PosContext.Provider>
  );
}

export default AppShell;
