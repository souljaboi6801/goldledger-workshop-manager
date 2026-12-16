"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";
import { Field, fieldClass } from "@/components/screen-parts";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/* The parts of the Master pages: a list, a form in a dialog, and a question before deleting. */

export function MasterHeading({ title, addLabel, onAdd }: { title: string; addLabel: string; onAdd: () => void }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-[32px] font-semibold leading-tight">{title}</h1>
      <Button onClick={onAdd} className="w-full sm:w-auto"><Plus /> {addLabel}</Button>
    </div>
  );
}

export function RowActions({ name, onEdit, onDelete }: { name: string; onEdit?: () => void; onDelete: () => void }) {
  return (
    <div className="flex justify-end">
      {onEdit && <Button variant="ghost" size="icon" title="Edit" aria-label={`Edit ${name}`} onClick={onEdit}><Pencil /></Button>}
      <Button variant="ghost" size="icon" title="Delete" aria-label={`Delete ${name}`} className="hover:text-destructive" onClick={onDelete}><Trash2 /></Button>
    </div>
  );
}

/** A text box that belongs to a form, with its error under it. */
export function TextField<T extends FieldValues>({ form, name, label, hint, className, ...input }: {
  form: UseFormReturn<T>; name: Path<T>; label: string; hint?: string; className?: string;
} & Pick<React.ComponentProps<"input">, "type" | "placeholder">) {
  return (
    <Field label={label} hint={hint} className={className} error={form.getFieldState(name, form.formState).error?.message}>
      <input className={fieldClass} {...input} {...form.register(name)} />
    </Field>
  );
}

export function FormDialog<T extends FieldValues>({ title, open, onOpenChange, form, onSave, saving, saveLabel, children }: {
  title: string; open: boolean; onOpenChange: (open: boolean) => void; form: UseFormReturn<T>;
  onSave: (values: T) => void; saving: boolean; saveLabel: string; children: React.ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form onSubmit={form.handleSubmit(onSave)} className="space-y-4">
          {children}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} {saveLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks first. It stays open until the delete is done (`onClose` is called by the page). */
export function DeleteDialog({ title, open, onClose, onDelete, deleting, children }: {
  title: string; open: boolean; onClose: () => void; onDelete: () => void; deleting: boolean; children: React.ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleting}
            onClick={(e) => { e.preventDefault(); onDelete(); }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
