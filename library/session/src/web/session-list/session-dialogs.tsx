/** The dialogs the list asks in: a new name for a conversation or a folder, and a deletion. */
import { useRef, useState, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Skeleton,
  Spinner,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { S, useCloseOutsidePages } from "@prismshadow/penguin-web/internal";

/**
 * Keeps a dialog mounted through its closing motion: `children` gets the last value it was
 * opened with, whether it is open, and `closed` for the dialog's `onOpenChangeComplete`, which
 * unmounts it once the exit has played (DESIGN.md §Motion, presence).
 */
export function Linger<T>({
  value,
  children,
}: {
  value: T | null;
  children: (value: T, open: boolean, closed: () => void) => ReactNode;
}) {
  const [kept, setKept] = useState<T | null>(value);
  if (value !== null && value !== kept) setKept(value);
  const shown = value ?? kept;
  if (shown === null) return null;
  return children(shown, value !== null, () => {
    if (value === null) setKept(null);
  });
}

/** One name in a dialog. Its draft is the dialog's own, so closing with typed text asks first. */
export function RenameDialog({
  id,
  open,
  onClosed,
  title,
  label,
  name,
  maxLength,
  placeholder,
  hint,
  needsName = false,
  busy = false,
  error,
  onRename,
  onEdit,
  onClose,
}: {
  /** The field's. */
  id: string;
  open: boolean;
  /** The closing motion ended: the host unmounts the dialog. */
  onClosed: () => void;
  title: string;
  label: string;
  /** The name as it is. */
  name: string;
  maxLength: number;
  placeholder?: string;
  hint?: string;
  /** A blank name is no name. */
  needsName?: boolean;
  busy?: boolean;
  /** Why the last rename did not land. */
  error?: ReactNode;
  onRename: (name: string) => void;
  /** The text was edited again after an `error`. */
  onEdit?: () => void;
  onClose: () => void;
}) {
  const form = useFormDraft(name);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const finalFocus = useCloseOutsidePages(open && !busy && !form.dirty, onClose);
  const refused = needsName && !form.draft.trim();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed();
      }}
    >
      <DialogContent className="sm:max-w-md" finalFocus={finalFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* A form's submit: Enter saves, but not the Enter that takes an input method's word. */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !refused) onRename(form.draft);
          }}
        >
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input
              id={id}
              value={form.draft}
              placeholder={placeholder}
              // The whole old name is chosen, so typing replaces it.
              onFocus={(e) => e.currentTarget.select()}
              maxLength={maxLength}
              aria-invalid={error ? true : undefined}
              onChange={(e) => {
                form.setDraft(e.target.value);
                if (error) onEdit?.();
              }}
            />
            {hint !== undefined && <FieldDescription>{hint}</FieldDescription>}
            {error ? <FieldError>{error}</FieldError> : null}
          </Field>
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || refused}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * A delete confirmation: names what goes, and while the request is out it stays open with
 * both buttons locked. It keeps its last words through its closing motion.
 */
export function ConfirmDelete({
  open,
  title,
  body,
  counting = false,
  busy = false,
  onClose,
  onClosed,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string | null;
  /** What goes is still being counted: the words only keep their place, and nothing can go yet. */
  counting?: boolean;
  busy?: boolean;
  onClose: () => void;
  /** The closing motion ended. */
  onClosed?: () => void;
  onConfirm: () => void;
}) {
  const shown = useRef("");
  if (body !== null) shown.current = body;
  const finalFocus = useCloseOutsidePages(open && !busy, onClose);
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next) onClosed?.();
      }}
    >
      <AlertDialogContent finalFocus={finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {counting ? (
            <AlertDialogDescription render={<div />} aria-busy>
              <Skeleton>{shown.current}</Skeleton>
            </AlertDialogDescription>
          ) : (
            <AlertDialogDescription>{shown.current}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <Button variant="destructive" disabled={busy || counting} onClick={onConfirm}>
            {busy && <Spinner />}
            {S.common.delete}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
