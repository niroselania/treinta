import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/pos-common";
import type { Contact, ContactInput } from "@/lib/pos-data";

export function ContactDialog({ title, contact, onSave, onClose }: {
  title: string; contact: Contact | null; onSave: (c: ContactInput) => Promise<boolean>; onClose: () => void;
}) {
  const [f, setF] = useState({ name: contact?.name ?? "", phone: contact?.phone ?? "", notes: contact?.notes ?? "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.name.trim()) return setError("Escribí el nombre.");
    setBusy(true);
    const ok = await onSave({ name: f.name.trim(), phone: f.phone.trim(), notes: f.notes.trim() });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <Field id="ct-name" label="Nombre"><Input id="ct-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field id="ct-phone" label="Teléfono / WhatsApp"><Input id="ct-phone" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field id="ct-notes" label="Notas"><Input id="ct-notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={busy} onClick={() => void save()}>Guardar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const waLink = (phone: string, text?: string) => {
  const digits = phone.replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}` : null;
};
