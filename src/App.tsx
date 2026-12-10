import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { ConfirmDialogProvider } from "@/components/confirm-dialog";
import { AppShell } from "@/components/app-shell";
import { SellPage } from "@/pages/vender";
import { BalancePage } from "@/pages/balance";
import { StatsPage } from "@/pages/estadisticas";
import { InventoryPage } from "@/pages/inventario";
import { CustomersPage } from "@/pages/clientes";
import { SuppliersPage } from "@/pages/proveedores";
import { SettingsPage } from "@/pages/configuracion";

export function App() {
  return (
    <ConfirmDialogProvider>
      <HashRouter>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route index element={<Navigate to="/vender" replace />} />
            <Route path="vender" element={<SellPage />} />
            <Route path="balance" element={<BalancePage />} />
            <Route path="estadisticas" element={<StatsPage />} />
            <Route path="inventario" element={<InventoryPage />} />
            <Route path="clientes" element={<CustomersPage />} />
            <Route path="proveedores" element={<SuppliersPage />} />
            <Route path="configuracion" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/vender" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </ConfirmDialogProvider>
  );
}
