import { useRef, useState } from "react";
import { ImagePlus, PackagePlus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, Kpi, PageHeader, ProductThumb, stockTone } from "@/components/pos-common";
import { useConfirm } from "@/hooks/use-confirm";
import { cn } from "@/lib/utils";
import { api, money, num, resizeImage, usePos, type Product } from "@/lib/pos-data";

export function InventoryPage() {
  const { data, act } = usePos();
  const confirm = useConfirm();
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [entry, setEntry] = useState<Product | null>(null);
  const categories = Array.from(new Set(data.products.map((p) => p.category))).sort((a, b) => a.localeCompare(b));
  const q = query.trim().toLowerCase();
  const rows = data.products.filter((p) => (!q || p.name.toLowerCase().includes(q) || p.barcode.includes(query.trim()))
    && (!cat || p.category === cat) && (!onlyLow || p.stock <= p.minStock));
  const value = data.products.reduce((s, p) => s + p.stock * p.cost, 0);
  const saleValue = data.products.reduce((s, p) => s + p.stock * p.price, 0);
  const low = data.products.filter((p) => p.stock <= p.minStock).length;

  const remove = async (p: Product) => {
    if (!(await confirm({ title: `¿Eliminar ${p.name}?`, description: "Las ventas ya registradas se conservan.", confirmLabel: "Eliminar", destructive: true }))) return;
    await act(() => api.deleteProduct(p.id), "Producto eliminado");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <PageHeader title="Inventario">
        <Button onClick={() => setEditing("new")}><PackagePlus aria-hidden="true" />Crear producto</Button>
      </PageHeader>
      <div className="flex flex-col gap-4 p-4 lg:p-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi label="Productos" value={String(data.products.length)} />
          <Kpi label="Valor al costo" value={money(value)} />
          <Kpi label="Valor a precio de venta" value={money(saleValue)} />
          <Kpi label="Con stock bajo" value={String(low)} tone={low ? "bad" : undefined} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="Buscar por nombre o código" placeholder="Buscar por nombre o código" value={query} onChange={(e) => setQuery(e.target.value)} className="bg-card pl-8" />
          </div>
          <NativeSelect aria-label="Categoría" value={cat} onChange={(e) => setCat(e.target.value)}>
            <NativeSelectOption value="">Todas las categorías</NativeSelectOption>
            {categories.map((c) => <NativeSelectOption key={c} value={c}>{c}</NativeSelectOption>)}
          </NativeSelect>
          <Button variant={onlyLow ? "default" : "outline"} aria-pressed={onlyLow} onClick={() => setOnlyLow((v) => !v)}>Solo stock bajo</Button>
        </div>
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Producto</TableHead>
                <TableHead scope="col">Categoría</TableHead>
                <TableHead scope="col">Código</TableHead>
                <TableHead scope="col" className="text-right">Costo</TableHead>
                <TableHead scope="col" className="text-right">Precio</TableHead>
                <TableHead scope="col" className="text-right">Ganancia</TableHead>
                <TableHead scope="col" className="text-right">Disponibles</TableHead>
                <TableHead scope="col"><span className="sr-only">Acciones</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const tone = stockTone(p);
                return (
                  <TableRow key={p.id}>
                    <TableCell><span className="flex items-center gap-3"><ProductThumb product={p} className="size-10 shrink-0" /><span className="font-medium">{p.name}</span></span></TableCell>
                    <TableCell>{p.category}</TableCell>
                    <TableCell className="font-mono text-xs">{p.barcode || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(p.cost)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(p.price)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(p.price - p.cost)}{p.price > 0 && <span className="ml-1 text-xs text-muted-foreground">({Math.round(((p.price - p.cost) / p.price) * 100)}%)</span>}</TableCell>
                    <TableCell className="text-right"><Badge className={cn("border-0 tabular-nums", tone.badge)}>{p.stock}</Badge><span className="ml-1 text-xs text-muted-foreground">mín. {p.minStock}</span></TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" onClick={() => setEntry(p)}>Entrada</Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>Editar</Button>
                        <Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${p.name}`} onClick={() => void remove(p)}><Trash2 /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {!rows.length && <TableRow><TableCell colSpan={8} className="py-8 text-center">Sin productos para mostrar</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      </div>
      {editing && <ProductDialog product={editing === "new" ? null : editing} categories={categories} onClose={() => setEditing(null)} />}
      {entry && <EntryDialog product={entry} onClose={() => setEntry(null)} />}
    </div>
  );
}

function ProductDialog({ product, categories, onClose }: { product: Product | null; categories: string[]; onClose: () => void }) {
  const { act } = usePos();
  const [f, setF] = useState({
    name: product?.name ?? "", category: product?.category ?? "", barcode: product?.barcode ?? "",
    cost: String(product?.cost ?? ""), price: String(product?.price ?? ""),
    stock: String(product?.stock ?? ""), minStock: String(product?.minStock ?? "2"),
  });
  const [image, setImage] = useState<string | null>(null); // nueva foto (data URL)
  const [dropImage, setDropImage] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const pick = async (file?: File) => {
    if (!file) return;
    try { setImage(await resizeImage(file)); setDropImage(false); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo leer la imagen"); }
  };

  const save = async () => {
    const vals = { cost: num(f.cost || "0"), price: num(f.price), stock: num(f.stock || "0"), minStock: num(f.minStock || "0") };
    if (!f.name.trim() || !f.category.trim()) return setError("Completá nombre y categoría.");
    if (Object.values(vals).some((v) => !Number.isFinite(v) || v < 0)) return setError("Revisá los números: deben ser 0 o mayores.");
    if (!Number.isInteger(vals.stock) || !Number.isInteger(vals.minStock)) return setError("El stock debe ser un número entero.");
    const rec = { name: f.name.trim(), category: f.category.trim().toUpperCase(), barcode: f.barcode.trim(), ...vals };
    setBusy(true);
    const ok = await act(async () => {
      const { id } = product ? await api.updateProduct(product.id, rec) : await api.createProduct(rec);
      if (image) await api.setImage(id, image);
      else if (dropImage && product) await api.removeImage(id);
    }, product ? "Producto actualizado" : "Producto creado");
    setBusy(false);
    if (ok) onClose();
  };
  const preview = image ?? (!dropImage && product?.imageVer ? `api/products/${product.id}/image?v=${product.imageVer}` : null);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{product ? "Editar producto" : "Crear producto"}</DialogTitle></DialogHeader>
        <div className="flex items-center gap-4">
          <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-slate-100">
            {preview ? <img src={preview} alt="Foto del producto" className="size-full object-cover" /> : <ImagePlus className="size-8 text-slate-400" aria-hidden="true" />}
          </span>
          <div className="flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void pick(e.target.files?.[0])} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}><ImagePlus aria-hidden="true" />{preview ? "Cambiar foto" : "Agregar foto"}</Button>
            {preview && <Button variant="ghost" size="sm" onClick={() => { setImage(null); setDropImage(true); }}>Quitar foto</Button>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field id="f-name" label="Nombre"><Input id="f-name" value={f.name} onChange={set("name")} autoFocus /></Field></div>
          <Field id="f-cat" label="Categoría"><Input id="f-cat" list="cats" value={f.category} onChange={set("category")} /></Field>
          <datalist id="cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <Field id="f-code" label="Código de barras (opcional)"><Input id="f-code" value={f.barcode} onChange={set("barcode")} placeholder="Escaneá o escribí" onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} /></Field>
          <Field id="f-cost" label="Costo"><Input id="f-cost" inputMode="decimal" value={f.cost} onChange={set("cost")} /></Field>
          <Field id="f-price" label="Precio de venta"><Input id="f-price" inputMode="decimal" value={f.price} onChange={set("price")} /></Field>
          <Field id="f-stock" label="Cantidad disponible"><Input id="f-stock" inputMode="numeric" value={f.stock} onChange={set("stock")} /></Field>
          <Field id="f-min" label="Avisar cuando queden"><Input id="f-min" inputMode="numeric" value={f.minStock} onChange={set("minStock")} /></Field>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={busy} onClick={() => void save()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EntryDialog({ product, onClose }: { product: Product; onClose: () => void }) {
  const { act } = usePos();
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [error, setError] = useState("");
  const save = async () => {
    const n = num(qty); const c = cost.trim() ? num(cost) : undefined;
    if (!Number.isInteger(n) || n <= 0) return setError("Ingresá una cantidad entera mayor a 0.");
    if (c !== undefined && (!Number.isFinite(c) || c < 0)) return setError("Revisá el costo.");
    if (await act(() => api.stockEntry(product.id, n, c), `+${n} de ${product.name}`)) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Entrada de mercadería · {product.name}</DialogTitle></DialogHeader>
        <p className="text-sm">Disponibles ahora: {product.stock}</p>
        <div className="grid grid-cols-2 gap-3">
          <Field id="entrada" label="Cantidad que ingresa"><Input id="entrada" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
          <Field id="entrada-costo" label="Nuevo costo (opcional)"><Input id="entrada-costo" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder={money(product.cost)} /></Field>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={() => void save()}>Sumar al stock</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
