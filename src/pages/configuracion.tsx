import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, PageHeader } from "@/components/pos-common";
import { api, usePos } from "@/lib/pos-data";

export function SettingsPage() {
  const { data, act } = usePos();
  const [f, setF] = useState(data.settings);
  const [error, setError] = useState("");
  useEffect(() => setF(data.settings), [data.settings.businessName, data.settings.ownerName]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!f.businessName.trim()) return setError("Escribí el nombre del negocio.");
    setError("");
    await act(() => api.saveSettings({ businessName: f.businessName.trim(), ownerName: f.ownerName.trim() }), "Configuración guardada");
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Configuraciones" />
      <div className="flex max-w-xl flex-col gap-6 p-4 lg:p-6">
        <section aria-labelledby="neg" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <h2 id="neg" className="text-base font-semibold">Datos del negocio</h2>
          <Field id="cf-nombre" label="Nombre del negocio"><Input id="cf-nombre" value={f.businessName} onChange={(e) => setF({ ...f, businessName: e.target.value })} /></Field>
          <Field id="cf-duenio" label="Tu nombre"><Input id="cf-duenio" value={f.ownerName} onChange={(e) => setF({ ...f, ownerName: e.target.value })} placeholder="Propietario" /></Field>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-fit" onClick={() => void save()}>Guardar</Button>
        </section>
        <section aria-labelledby="bk" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <h2 id="bk" className="text-base font-semibold">Copia de seguridad</h2>
          <p className="text-sm">Descargá una copia completa de la base de datos (productos, ventas, gastos, clientes y caja). Guardala en un lugar seguro.</p>
          <Button asChild variant="outline" className="w-fit"><a href="api/backup" download><Download aria-hidden="true" />Descargar copia</a></Button>
        </section>
      </div>
    </div>
  );
}
